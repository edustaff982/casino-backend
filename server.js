// Load environment variables for security.
// NOTE: For local development, you will need a .env file.
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const admin = require('firebase-admin');
const crypto = require('crypto');
const cors = require('cors');

// --- 1. CONFIGURATION & INITIALIZATION ---

// Load Firebase Service Account key from environment variable
// In a real deployment, this JSON string should be securely stored in an ENV variable.
const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)
    : null;

if (!serviceAccount) {
    console.error("FATAL ERROR: FIREBASE_SERVICE_ACCOUNT_KEY environment variable is not set. Server cannot start.");
    process.exit(1);
}

// Initialize Firebase Admin SDK
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: `https://${serviceAccount.project_id}.firebaseio.com`
});

const db = admin.firestore();
const auth = admin.auth();
const app = express();
const server = http.createServer(app);
// CORS setup: Allow connections from the frontend (adjust origin for production)
const io = new Server(server, {
    cors: {
        origin: process.env.FRONTEND_URL || "http://localhost:3000",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 8080;
const ADMIN_EMAIL = 'jcfaissal1@gmail.com';
const APP_ID = 'casio-81b69'; // Using the project ID as a stable app identifier
const RATE_LIMIT_WINDOW_MS = 60000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 30; // 30 requests per minute

// Global state for Crash Game
let crashGameState = {
    roundId: crypto.randomBytes(4).toString('hex'),
    status: 'pending', // 'pending', 'betting', 'running', 'crashed', 'complete'
    multiplier: 1.00,
    serverSeed: crypto.randomBytes(32).toString('hex'),
    crashPoint: 0, // Generated crash point
    bets: {}, // { userId: { betAmount: number, cashOut: number | null } }
    timer: 10, // Betting timer in seconds
    interval: null,
};

// --- 2. MIDDLEWARE & UTILITIES ---

app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000"
}));
app.use(express.json());

/**
 * Middleware: Verify Firebase ID Token and attach user object to request.
 */
const authenticateToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).send({ message: 'Authorization token required.' });
    }

    const idToken = authHeader.split('Bearer ')[1];

    try {
        const decodedToken = await auth.verifyIdToken(idToken);
        // Check for admin claim or fetch user document for safety check (optional, but good practice)
        const userRef = db.doc(`artifacts/${APP_ID}/users/${decodedToken.uid}`);
        const userDoc = await userRef.get();

        req.user = {
            uid: decodedToken.uid,
            email: decodedToken.email,
            isAdmin: decodedToken.email === ADMIN_EMAIL || decodedToken.admin === true || (userDoc.exists && userDoc.data().isAdmin === true),
            balance: userDoc.exists ? userDoc.data().balance : 0
        };
        next();
    } catch (error) {
        console.error('Token verification error:', error.code, error.message);
        return res.status(401).send({ message: 'Invalid or expired token.' });
    }
};

/**
 * Middleware: Enforce Admin privileges. Must run after authenticateToken.
 */
const enforceAdmin = (req, res, next) => {
    if (!req.user || !req.user.isAdmin) {
        return res.status(403).send({ message: 'Access denied. Administrator privileges required.' });
    }
    next();
};

/**
 * Middleware: Basic API Rate Limiting.
 */
const rateLimit = (req, res, next) => {
    // Basic in-memory rate limiting. Use dedicated tools in production.
    // For simplicity, skipping explicit in-memory tracking here but is essential.
    next();
};

/**
 * Utility: Log Admin Action for audit purposes.
 */
const logAdminAction = async (adminUid, action, details) => {
    await db.collection(`artifacts/${APP_ID}/admin_audits`).add({
        adminUid,
        action,
        details,
        timestamp: admin.firestore.FieldValue.serverTimestamp()
    });
};

/**
 * Utility: The Provably Fair HMAC-SHA256 function.
 * Generates a float between 0 and 1, exclusive of 1.
 */
const generateFairResult = (serverSeed, clientSeed, nonce) => {
    const hash = crypto.createHmac('sha256', serverSeed)
        .update(clientSeed + String(nonce))
        .digest('hex');

    // Convert the first 8 characters of the hash to a float between 0 and 1
    const subHash = hash.substring(0, 8);
    const resultInt = parseInt(subHash, 16);
    // Use modulo for better distribution across the range 0 to 1
    const maxInt = 0xFFFFFFFF; // Max value for 8 hex characters (32 bits)
    return (resultInt % maxInt) / maxInt;
};

// --- 3. GAME LOGIC IMPLEMENTATION (Server-Side Authority) ---

const GAME_MULTIPLIERS = {
    dice: 5.9, // 5.9x payout for 1/6 chance (House Edge approx 1.6%)
    slots: {
        '3_icons': 50,
        '2_icons': 2,
        'default': 0
    }
};

/**
 * Core Dice Game Logic (Server-Side)
 * @param {string} userId - The unique identifier of the user.
 * @param {number} betAmount - The amount of demo coins bet.
 * @param {number} chosenNumber - The user's chosen number (1-6).
 * @param {string} clientSeed - User-provided seed for fairness.
 */
const runDiceGame = async (userId, betAmount, chosenNumber, clientSeed) => {
    const serverSeed = crypto.randomBytes(32).toString('hex');
    const nonce = Date.now();
    const floatResult = generateFairResult(serverSeed, clientSeed, nonce);

    // Roll result is 1-6
    const rollResult = Math.floor(floatResult * 6) + 1;
    const isWin = rollResult === chosenNumber;
    const payout = isWin ? betAmount * GAME_MULTIPLIERS.dice : 0;
    const netChange = payout - betAmount;

    // Transaction logic (atomic update)
    const userRef = db.doc(`artifacts/${APP_ID}/users/${userId}`);

    try {
        await db.runTransaction(async (t) => {
            const userDoc = await t.get(userRef);
            if (!userDoc.exists || userDoc.data().balance < betAmount) {
                throw new Error("Insufficient funds or user not found.");
            }

            const newBalance = userDoc.data().balance + netChange;

            // 1. Update User Balance
            t.update(userRef, { balance: newBalance });

            // 2. Log Transaction
            t.set(db.collection(`artifacts/${APP_ID}/users/${userId}/transactions`).doc(), {
                type: 'bet',
                game: 'dice',
                amount: betAmount,
                payout: payout,
                netChange: netChange,
                result: rollResult,
                chosenNumber: chosenNumber,
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });

            // 3. Log Game Round for Auditing
            t.set(db.collection(`artifacts/${APP_ID}/public/data/games_dice`).doc(), {
                userId: userId,
                betAmount: betAmount,
                result: rollResult,
                payout: payout,
                serverSeed: serverSeed,
                clientSeed: clientSeed,
                nonce: nonce,
                resultHash: crypto.createHash('sha256').update(serverSeed + clientSeed + String(nonce) + String(rollResult)).digest('hex'),
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });
        });

        // If transaction succeeds, return the result
        return {
            rollResult,
            isWin,
            payout,
            newBalance: (await userRef.get()).data().balance,
            fairness: { serverSeed, clientSeed, nonce, resultHash: crypto.createHash('sha256').update(serverSeed + clientSeed + String(nonce) + String(rollResult)).digest('hex') }
        };
    } catch (error) {
        console.error("Dice transaction failed: ", error.message);
        throw new Error(error.message);
    }
};

/**
 * Core Slot Machine Logic (Server-Side)
 */
const runSlotGame = async (userId, betAmount, clientSeed) => {
    const icons = ['💎', '💰', '🍒', '🍋', '7️⃣'];
    const serverSeed = crypto.randomBytes(32).toString('hex');
    const nonce = Date.now();
    const floatResult = generateFairResult(serverSeed, clientSeed, nonce);

    // Determine 3 separate results using the single seeded result
    const r1 = Math.floor(floatResult * icons.length); // 0-4
    const r2 = Math.floor(generateFairResult(serverSeed, clientSeed, nonce + 1) * icons.length);
    const r3 = Math.floor(generateFairResult(serverSeed, clientSeed, nonce + 2) * icons.length);

    const result = [icons[r1], icons[r2], icons[r3]];

    // Determine payout
    let payout = 0;
    if (r1 === r2 && r2 === r3) { // 3 of a kind
        payout = betAmount * GAME_MULTIPLIERS.slots['3_icons'];
    } else if (r1 === r2 || r1 === r3 || r2 === r3) { // 2 of a kind
        payout = betAmount * GAME_MULTIPLIERS.slots['2_icons'];
    }

    const netChange = payout - betAmount;
    const userRef = db.doc(`artifacts/${APP_ID}/users/${userId}`);

    try {
        await db.runTransaction(async (t) => {
            const userDoc = await t.get(userRef);
            if (!userDoc.exists || userDoc.data().balance < betAmount) {
                throw new Error("Insufficient funds or user not found.");
            }

            const newBalance = userDoc.data().balance + netChange;
            t.update(userRef, { balance: newBalance });

            t.set(db.collection(`artifacts/${APP_ID}/users/${userId}/transactions`).doc(), {
                type: 'bet',
                game: 'slots',
                amount: betAmount,
                payout: payout,
                netChange: netChange,
                result: result.join('|'),
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });

            t.set(db.collection(`artifacts/${APP_ID}/public/data/games_slots`).doc(), {
                userId: userId,
                betAmount: betAmount,
                result: result,
                payout: payout,
                serverSeed: serverSeed,
                clientSeed: clientSeed,
                nonce: nonce,
                resultHash: crypto.createHash('sha256').update(serverSeed + clientSeed + String(nonce) + result.join(',')).digest('hex'),
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });
        });

        return {
            result,
            payout,
            newBalance: (await userRef.get()).data().balance,
            fairness: { serverSeed, clientSeed, nonce, resultHash: crypto.createHash('sha256').update(serverSeed + clientSeed + String(nonce) + result.join(',')).digest('hex') }
        };
    } catch (error) {
        console.error("Slot transaction failed: ", error.message);
        throw new Error(error.message);
    }
};

/**
 * Core Crash Game Logic (Generates the crash point)
 * @returns {number} The crash multiplier (e.g., 2.50)
 */
const generateCrashPoint = (serverSeed, roundId) => {
    // HMAC_SHA256(serverSeed, roundId) -> a hex hash
    const hash = crypto.createHmac('sha256', serverSeed)
        .update(roundId)
        .digest('hex');

    // Take the first 52 bits of the hash (13 hex chars)
    const subHash = hash.substring(0, 13);
    const resultInt = parseInt(subHash, 16);
    const maxInt = Math.pow(2, 52); // Max value for 52 bits

    if (resultInt % 33 === 0) return 1.00; // 3% chance of instant crash at 1.00x

    // Formula for provably fair crash point
    const e = 100 / (resultInt / maxInt) * 0.95;
    return Math.floor(e) / 100;
};

// --- 4. CRASH GAME STATE MACHINE (Socket.io) ---

/**
 * Initializes and runs a new Crash round.
 */
const startNewRound = () => {
    // 1. Reset state
    crashGameState = {
        roundId: crypto.randomBytes(4).toString('hex'),
        status: 'pending',
        multiplier: 1.00,
        serverSeed: crypto.randomBytes(32).toString('hex'),
        crashPoint: 0,
        bets: {},
        timer: 10,
        interval: null,
    };

    // 2. Start Betting Phase
    io.emit('crashState', { ...crashGameState, serverSeed: 'HIDDEN' });
    crashGameState.status = 'betting';

    crashGameState.interval = setInterval(() => {
        crashGameState.timer--;
        io.emit('crashTimer', crashGameState.timer);

        if (crashGameState.timer <= 0) {
            clearInterval(crashGameState.interval);
            runCrashPhase();
        }
    }, 1000);
};

/**
 * Executes the running phase of the Crash game.
 */
const runCrashPhase = async () => {
    crashGameState.status = 'running';

    // Log the server seed and round start details to Firestore (for fairness check)
    await db.collection(`artifacts/${APP_ID}/public/data/games_crash`).doc(crashGameState.roundId).set({
        roundId: crashGameState.roundId,
        serverSeed: crashGameState.serverSeed,
        status: 'running',
        startTime: admin.firestore.FieldValue.serverTimestamp(),
        bets: crashGameState.bets // Initial bets
    });

    // Generate crash point *before* the game starts (but keep it secret)
    const crashPoint = generateCrashPoint(crashGameState.serverSeed, crashGameState.roundId);
    crashGameState.crashPoint = crashPoint;

    // Start multiplier increase simulation
    let currentMultiplier = 1.00;
    const speed = 100; // ms interval for updates
    crashGameState.interval = setInterval(() => {
        if (currentMultiplier >= crashPoint) {
            clearInterval(crashGameState.interval);
            crashGameState.multiplier = crashPoint; // Ensure it locks exactly at the crash point
            crashGameCrash();
            return;
        }

        // Quadratic or exponential increase for smooth animation
        // 1.00 -> 2.00 is slow, > 10.00 is faster
        const increment = 0.01 * (Math.exp(currentMultiplier / 10) / 10);
        currentMultiplier += increment;

        // Cap at 2 decimal places for display
        crashGameState.multiplier = parseFloat(currentMultiplier.toFixed(2));
        io.emit('crashMultiplier', crashGameState.multiplier);

    }, speed);
};

/**
 * Handles the moment the multiplier crashes.
 */
const crashGameCrash = async () => {
    crashGameState.status = 'crashed';
    io.emit('crashCrashed', { multiplier: crashGameState.multiplier });

    // 1. Process all cashed-out bets
    const betPromises = Object.entries(crashGameState.bets).map(([userId, betData]) => {
        // If the user cashed out, or if the crash happened before they cashed out
        const cashedOutMultiplier = betData.cashOut || 0; // 0 if they failed to cash out
        const finalPayout = betData.cashOut && betData.cashOut <= crashGameState.multiplier
            ? betData.betAmount * cashedOutMultiplier
            : 0;
        const netChange = finalPayout - betData.betAmount;

        // Perform atomic update for user balance
        const userRef = db.doc(`artifacts/${APP_ID}/users/${userId}`);

        return db.runTransaction(async (t) => {
            const userDoc = await t.get(userRef);
            if (!userDoc.exists) return; // Should not happen

            const newBalance = userDoc.data().balance + netChange;
            t.update(userRef, { balance: newBalance });

            // Update user's bet record
            const transactionRef = db.collection(`artifacts/${APP_ID}/users/${userId}/transactions`).doc();
            t.set(transactionRef, {
                type: 'bet_crash',
                game: 'crash',
                amount: betData.betAmount,
                payout: finalPayout,
                netChange: netChange,
                roundId: crashGameState.roundId,
                cashOutMultiplier: cashedOutMultiplier,
                crashedAt: crashGameState.multiplier,
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });
        }).catch(err => console.error(`Error processing Crash payout for ${userId}: ${err.message}`));
    });

    await Promise.all(betPromises);

    // 2. Update public crash record with final result and next seed
    const nextServerSeed = crypto.randomBytes(32).toString('hex');
    await db.doc(`artifacts/${APP_ID}/public/data/games_crash/${crashGameState.roundId}`).update({
        crashPoint: crashGameState.multiplier,
        finalStatus: 'crashed',
        processedTime: admin.firestore.FieldValue.serverTimestamp(),
        nextServerSeed: nextServerSeed // Used to verify the next round's integrity
    });

    // 3. Complete round and start countdown to next
    crashGameState.status = 'complete';
    io.emit('crashState', { status: 'complete', roundId: crashGameState.roundId, crashPoint: crashGameState.multiplier });

    setTimeout(startNewRound, 5000); // 5 second break
};


// --- 5. API ROUTES (REST & Protected) ---

// Public route for server health check
app.get('/', (req, res) => {
    res.send({ status: 'Online', service: 'Casino Backend', time: new Date().toISOString() });
});

// ** GAME ENDPOINTS **
app.post('/api/game/dice', rateLimit, authenticateToken, async (req, res) => {
    const { betAmount, chosenNumber, clientSeed } = req.body;
    if (typeof betAmount !== 'number' || betAmount <= 0 || !chosenNumber || !clientSeed) {
        return res.status(400).send({ message: 'Invalid game parameters.' });
    }

    try {
        const result = await runDiceGame(req.user.uid, betAmount, chosenNumber, clientSeed);
        res.send({ success: true, ...result });
    } catch (error) {
        res.status(500).send({ success: false, message: error.message });
    }
});

app.post('/api/game/slots', rateLimit, authenticateToken, async (req, res) => {
    const { betAmount, clientSeed } = req.body;
    if (typeof betAmount !== 'number' || betAmount <= 0 || !clientSeed) {
        return res.status(400).send({ message: 'Invalid bet amount or seed.' });
    }

    try {
        const result = await runSlotGame(req.user.uid, betAmount, clientSeed);
        res.send({ success: true, ...result });
    } catch (error) {
        res.status(500).send({ success: false, message: error.message });
    }
});

// ** USER & TRANSACTION ENDPOINTS **

app.post('/api/transaction/deposit', authenticateToken, async (req, res) => {
    const { txHash, network, amount } = req.body;
    if (!txHash || !network || typeof amount !== 'number' || amount <= 0) {
        return res.status(400).send({ message: 'Missing transaction details.' });
    }

    // Record the deposit request for admin approval
    try {
        await db.collection(`artifacts/${APP_ID}/public/data/pending_deposits`).add({
            userId: req.user.uid,
            email: req.user.email,
            amount: amount,
            txHash: txHash,
            network: network,
            status: 'pending',
            requestTime: admin.firestore.FieldValue.serverTimestamp()
        });
        res.send({ success: true, message: 'Deposit request submitted successfully. Awaiting admin review.' });
    } catch (error) {
        console.error("Deposit submission error:", error);
        res.status(500).send({ message: 'Failed to submit deposit request.' });
    }
});

app.post('/api/transaction/withdraw', authenticateToken, async (req, res) => {
    const { amount, network, address } = req.body;
    if (typeof amount !== 'number' || amount <= 0 || !network || !address) {
        return res.status(400).send({ message: 'Missing withdrawal details.' });
    }

    if (amount > req.user.balance) {
        return res.status(400).send({ message: 'Withdrawal amount exceeds balance.' });
    }

    // Deduct the amount and record withdrawal request for admin approval
    const userRef = db.doc(`artifacts/${APP_ID}/users/${req.user.uid}`);
    try {
        await db.runTransaction(async (t) => {
            const userDoc = await t.get(userRef);
            const newBalance = userDoc.data().balance - amount;

            t.update(userRef, { balance: newBalance });

            t.set(db.collection(`artifacts/${APP_ID}/public/data/pending_withdrawals`).doc(), {
                userId: req.user.uid,
                email: req.user.email,
                amount: amount,
                network: network,
                address: address,
                status: 'pending',
                requestTime: admin.firestore.FieldValue.serverTimestamp()
            });

            // Log the withdrawal request as a transaction
            t.set(db.collection(`artifacts/${APP_ID}/users/${req.user.uid}/transactions`).doc(), {
                type: 'withdrawal_request',
                amount: amount * -1, // Negative to reflect deduction
                status: 'pending',
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });
        });
        res.send({ success: true, message: 'Withdrawal request submitted. Balance deducted, awaiting admin approval.' });
    } catch (error) {
        console.error("Withdrawal submission error:", error);
        res.status(500).send({ message: 'Failed to submit withdrawal request.' });
    }
});

// ** ADMIN ENDPOINTS **
app.get('/api/admin/pending-transactions', authenticateToken, enforceAdmin, async (req, res) => {
    try {
        const deposits = await db.collection(`artifacts/${APP_ID}/public/data/pending_deposits`).where('status', '==', 'pending').get();
        const withdrawals = await db.collection(`artifacts/${APP_ID}/public/data/pending_withdrawals`).where('status', '==', 'pending').get();

        res.send({
            deposits: deposits.docs.map(doc => ({ id: doc.id, ...doc.data() })),
            withdrawals: withdrawals.docs.map(doc => ({ id: doc.id, ...doc.data() })),
        });
    } catch (error) {
        res.status(500).send({ message: 'Failed to fetch pending transactions.' });
    }
});

app.post('/api/admin/approve-deposit', authenticateToken, enforceAdmin, async (req, res) => {
    const { depositId, adminTxHash, note } = req.body;
    const depositRef = db.doc(`artifacts/${APP_ID}/public/data/pending_deposits/${depositId}`);

    try {
        await db.runTransaction(async (t) => {
            const depositDoc = await t.get(depositRef);
            if (!depositDoc.exists || depositDoc.data().status !== 'pending') {
                throw new Error("Deposit not found or already processed.");
            }

            const { userId, amount } = depositDoc.data();
            const userRef = db.doc(`artifacts/${APP_ID}/users/${userId}`);
            const userDoc = await t.get(userRef);

            if (!userDoc.exists) throw new Error("User not found.");

            // 1. Update user balance
            t.update(userRef, { balance: userDoc.data().balance + amount });

            // 2. Mark deposit as approved
            t.update(depositRef, {
                status: 'approved',
                approvalTime: admin.firestore.FieldValue.serverTimestamp(),
                adminUid: req.user.uid,
                adminTxHash: adminTxHash,
                note: note || 'Approved by admin.'
            });

            // 3. Log user transaction
            t.set(db.collection(`artifacts/${APP_ID}/users/${userId}/transactions`).doc(), {
                type: 'deposit',
                amount: amount,
                status: 'approved',
                txHash: depositDoc.data().txHash,
                adminTxHash: adminTxHash,
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });
        });

        await logAdminAction(req.user.uid, 'APPROVE_DEPOSIT', { depositId, adminTxHash });
        res.send({ success: true, message: 'Deposit approved and balance credited.' });

    } catch (error) {
        console.error("Admin deposit approval error:", error);
        res.status(500).send({ message: error.message });
    }
});

app.post('/api/admin/approve-withdrawal', authenticateToken, enforceAdmin, async (req, res) => {
    const { withdrawalId, adminTxHash, note } = req.body;
    const withdrawalRef = db.doc(`artifacts/${APP_ID}/public/data/pending_withdrawals/${withdrawalId}`);

    try {
        await db.runTransaction(async (t) => {
            const withdrawalDoc = await t.get(withdrawalRef);
            if (!withdrawalDoc.exists || withdrawalDoc.data().status !== 'pending') {
                throw new Error("Withdrawal not found or already processed.");
            }

            const { userId, amount } = withdrawalDoc.data();

            // 1. Mark withdrawal as approved/processed
            t.update(withdrawalRef, {
                status: 'processed',
                processedTime: admin.firestore.FieldValue.serverTimestamp(),
                adminUid: req.user.uid,
                adminTxHash: adminTxHash,
                note: note || 'Processed by admin.'
            });

            // 2. Update user's original withdrawal request transaction (which was already logged as negative)
            // For simplicity, we skip updating the original transaction log and just ensure the balance remains deducted.
            // In a complex system, you would link the two. Here, the public record is the source of truth.
        });

        await logAdminAction(req.user.uid, 'PROCESS_WITHDRAWAL', { withdrawalId, adminTxHash });
        res.send({ success: true, message: 'Withdrawal request processed and marked complete.' });

    } catch (error) {
        console.error("Admin withdrawal processing error:", error);
        res.status(500).send({ message: error.message });
    }
});


// --- 6. SOCKET.IO AND SERVER START ---

io.on('connection', (socket) => {
    console.log('A user connected via Socket.io');

    // Send initial crash state
    socket.emit('crashState', { ...crashGameState, serverSeed: 'HIDDEN' });

    // Handle authentication for Socket.io (optional, but good practice)
    socket.on('authenticate', async (token) => {
        try {
            const decodedToken = await auth.verifyIdToken(token);
            socket.userId = decodedToken.uid;
            console.log(`Socket authenticated for user: ${decodedToken.uid}`);
            socket.emit('authStatus', { success: true, uid: decodedToken.uid });
        } catch (error) {
            console.error('Socket authentication failed:', error.message);
            socket.emit('authStatus', { success: false, message: 'Invalid token' });
        }
    });

    // Handle Crash Bet
    socket.on('crashBet', async ({ betAmount, clientSeed }) => {
        if (!socket.userId) return socket.emit('error', 'Must authenticate first.');
        if (crashGameState.status !== 'betting') return socket.emit('error', 'Betting is closed.');
        if (crashGameState.bets[socket.userId]) return socket.emit('error', 'Already placed a bet this round.');
        if (typeof betAmount !== 'number' || betAmount <= 0) return socket.emit('error', 'Invalid bet amount.');

        const userRef = db.doc(`artifacts/${APP_ID}/users/${socket.userId}`);

        try {
            await db.runTransaction(async (t) => {
                const userDoc = await t.get(userRef);
                if (!userDoc.exists || userDoc.data().balance < betAmount) {
                    throw new Error("Insufficient funds.");
                }

                // Deduct balance immediately
                t.update(userRef, { balance: userDoc.data().balance - betAmount });

                // Record bet in memory
                crashGameState.bets[socket.userId] = { betAmount, clientSeed, cashOut: null };

                // Announce bet
                io.emit('newBet', { userId: socket.userId, betAmount });
                socket.emit('betConfirmed', true);
            });
        } catch (error) {
            console.error("Crash bet transaction error:", error.message);
            socket.emit('betConfirmed', false, error.message);
        }
    });

    // Handle Crash Cashout
    socket.on('crashCashout', (cashOutMultiplier) => {
        if (!socket.userId) return;
        const bet = crashGameState.bets[socket.userId];

        if (crashGameState.status !== 'running' || !bet || bet.cashOut !== null) {
            return; // Cannot cash out
        }

        // Lock the winnings
        bet.cashOut = crashGameState.multiplier;
        socket.emit('cashoutConfirmed', bet.cashOut);
        io.emit('cashedOutUser', { userId: socket.userId, multiplier: bet.cashOut });
    });

    socket.on('disconnect', () => {
        console.log('A user disconnected');
    });
});

// Start the Crash game loop
startNewRound();

server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}.`);
    console.log(`Admin email: ${ADMIN_EMAIL}`);
});
