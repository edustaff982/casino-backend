import React, { useState, useEffect, useCallback, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import {
    getAuth,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    sendPasswordResetEmail,
    onAuthStateChanged
} from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot, getDoc, collection, query, where, limit, orderBy } from 'firebase/firestore';
import io from 'socket.io-client';

// --- 1. CONFIGURATION & INITIALIZATION ---
// NOTE: In a real Next.js app, this should be loaded from .env.local
const firebaseConfig = {
    apiKey: "AIzaSyCwZNDvxJpUP0cO9OnEDIJNLJo8W1Tg304",
    authDomain: "casio-81b69.firebaseapp.com",
    projectId: "casio-81b69",
    storageBucket: "casio-81b69.firebasestorage.app",
    messagingSenderId: "669282925715",
    appId: "1:669282925715:web:6c447e3d16f38de03fe166",
    measurementId: "G-HVWRPLMSL8"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Backend URL (must match the server address)
const API_URL = 'http://localhost:8080'; // Change to deployed server URL
const SOCKET_URL = API_URL;

// Crypto addresses
const DEPOSIT_ADDRESSES = {
    'BSC USDT BEP20': {
        address: '0xfdae64afad697024fd31da918d38f59f6b',
        qr: 'https://placehold.co/200x200/10b981/ffffff?text=BSC+USDT'
    },
    'TRC20 (TRON)': {
        address: 'TJRaEJZJxmBGhY5pBcyqEdQTMnpF2BsDU4',
        qr: 'https://placehold.co/200x200/0ea5e9/ffffff?text=TRON+TRC20'
    }
};

const APP_ID = 'casio-81b69'; // Matches server

// --- 2. COMPONENTS & HELPER FUNCTIONS ---

// Simple sound player (requires Tone.js dependency for a clean, reliable sound)
const playSound = (type) => {
    // In a production app, you would use Tone.js or a simple Audio object.
    // For this single-file React component, we'll use a placeholder console log.
    // console.log(`[Sound] Playing ${type} effect.`);
};

// Custom Hook to manage authentication and user data
const useAuthAndData = () => {
    const [user, setUser] = useState(null);
    const [balance, setBalance] = useState(0);
    const [isAdmin, setIsAdmin] = useState(false);
    const [isAuthReady, setIsAuthReady] = useState(false);

    useEffect(() => {
        // 1. Auth Listener
        const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
            if (currentUser) {
                // Get token and check admin claims
                const tokenResult = await currentUser.getIdTokenResult(true);
                const isAdminUser = currentUser.email === 'jcfaissal1@gmail.com' || tokenResult.claims.admin === true;
                setIsAdmin(isAdminUser);
                setUser(currentUser);

                // 2. Firestore Listener for Balance/User Data
                const userRef = doc(db, `artifacts/${APP_ID}/users`, currentUser.uid);
                const unsubscribeData = onSnapshot(userRef, (docSnap) => {
                    if (docSnap.exists()) {
                        setBalance(docSnap.data().balance);
                        // Re-check admin flag from Firestore in case claims are slow
                        if (docSnap.data().isAdmin) setIsAdmin(true);
                    } else {
                        // New user: create document with demo balance
                        setDoc(userRef, {
                            email: currentUser.email,
                            balance: 1000,
                            isAdmin: currentUser.email === 'jcfaissal1@gmail.com'
                        });
                        setBalance(1000);
                    }
                    setIsAuthReady(true);
                }, (error) => {
                    console.error("Firestore user data error:", error);
                    setIsAuthReady(true);
                });
                return () => unsubscribeData(); // Cleanup data listener
            } else {
                setUser(null);
                setBalance(0);
                setIsAdmin(false);
                setIsAuthReady(true);
            }
        });

        return () => unsubscribeAuth(); // Cleanup auth listener
    }, []);

    return { user, balance, isAdmin, isAuthReady, setBalance };
};

// --- Auth Component ---

const AuthScreen = ({ onSetMessage }) => {
    const [isLogin, setIsLogin] = useState(true);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        onSetMessage(null);

        try {
            if (isLogin) {
                await signInWithEmailAndPassword(auth, email, password);
                onSetMessage({ type: 'success', text: 'Login successful! Welcome.' });
            } else {
                await createUserWithEmailAndPassword(auth, email, password);
                onSetMessage({ type: 'success', text: 'Account created! You have 1000 demo credits.' });
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: error.message });
        } finally {
            setLoading(false);
        }
    };

    const handleReset = async () => {
        if (!email) {
            onSetMessage({ type: 'error', text: 'Please enter your email to reset the password.' });
            return;
        }
        setLoading(true);
        try {
            await sendPasswordResetEmail(auth, email);
            onSetMessage({ type: 'success', text: 'Password reset email sent! Check your inbox.' });
        } catch (error) {
            onSetMessage({ type: 'error', text: error.message });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-900">
            <div className="w-full max-w-md bg-gray-800 p-8 rounded-xl shadow-2xl border border-blue-700/50">
                <h2 className="text-3xl font-bold text-center text-blue-400 mb-6">
                    {isLogin ? 'Login' : 'Sign Up'} to The Nexus
                </h2>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <input
                        type="email"
                        placeholder="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:ring-blue-500 focus:border-blue-500 transition duration-200"
                        required
                    />
                    <input
                        type="password"
                        placeholder="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:ring-blue-500 focus:border-blue-500 transition duration-200"
                        required
                    />
                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-3 bg-blue-600 hover:bg-blue-700 rounded-lg text-white font-semibold transition duration-300 shadow-md shadow-blue-500/50 disabled:opacity-50"
                    >
                        {loading ? 'Processing...' : (isLogin ? 'Sign In' : 'Create Account')}
                    </button>
                </form>
                <div className="flex justify-between mt-4 text-sm">
                    <button
                        onClick={() => setIsLogin(!isLogin)}
                        className="text-blue-400 hover:text-blue-300"
                    >
                        {isLogin ? 'Need an account? Sign Up' : 'Have an account? Login'}
                    </button>
                    {isLogin && (
                        <button
                            onClick={handleReset}
                            className="text-gray-400 hover:text-gray-300"
                            disabled={loading}
                        >
                            Forgot Password?
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

// --- Game Clients ---

const DiceGame = ({ user, balance, setBalance, onSetMessage }) => {
    const [betAmount, setBetAmount] = useState(10);
    const [chosenNumber, setChosenNumber] = useState(1);
    const [clientSeed, setClientSeed] = useState(crypto.randomUUID());
    const [rollResult, setRollResult] = useState(null);
    const [isRolling, setIsRolling] = useState(false);
    const [fairness, setFairness] = useState(null);

    const handleBet = async () => {
        if (!user || betAmount > balance || betAmount <= 0) {
            onSetMessage({ type: 'error', text: 'Invalid bet amount or insufficient balance.' });
            return;
        }
        setIsRolling(true);
        setRollResult(null);
        playSound('dice_roll');

        try {
            const idToken = await user.getIdToken();
            const response = await fetch(`${API_URL}/api/game/dice`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({ betAmount, chosenNumber, clientSeed })
            });

            const data = await response.json();
            if (data.success) {
                // Simulate roll animation
                setTimeout(() => {
                    setRollResult(data.rollResult);
                    setBalance(data.newBalance);
                    setFairness(data.fairness);
                    onSetMessage({ type: data.isWin ? 'success' : 'info', text: data.isWin ? `WIN! Payout: ${data.payout.toFixed(2)}` : 'LOST. Try again.' });
                    setIsRolling(false);
                    playSound(data.isWin ? 'win' : 'lose');
                    setClientSeed(crypto.randomUUID()); // Prepare next round's seed
                }, 1500); // Animation duration
            } else {
                onSetMessage({ type: 'error', text: data.message || 'Dice roll failed.' });
                setIsRolling(false);
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: 'Connection failed. Check server.' });
            setIsRolling(false);
        }
    };

    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-gray-700 space-y-4">
            <h3 className="text-2xl font-bold text-blue-400">Dice Roll</h3>
            <p className="text-gray-400">Choose a number and roll. Payout: x{GAME_MULTIPLIERS.dice}.</p>

            <div className="flex justify-around items-center space-x-4">
                {[1, 2, 3, 4, 5, 6].map(num => (
                    <button
                        key={num}
                        onClick={() => setChosenNumber(num)}
                        className={`w-12 h-12 rounded-lg font-bold text-xl transition duration-200 ${
                            chosenNumber === num ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/50' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                        }`}
                    >
                        {num}
                    </button>
                ))}
            </div>

            <input
                type="number"
                placeholder="Bet Amount"
                value={betAmount}
                onChange={(e) => setBetAmount(Math.max(1, parseInt(e.target.value) || 0))}
                className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:ring-blue-500"
                disabled={isRolling}
            />

            <button
                onClick={handleBet}
                disabled={isRolling || betAmount > balance || betAmount <= 0}
                className="w-full py-3 bg-green-600 hover:bg-green-700 rounded-lg text-white font-semibold transition duration-300 disabled:opacity-50"
            >
                {isRolling ? 'ROLLING...' : `Place Bet of ${betAmount} & Roll`}
            </button>

            <div className="text-center mt-4">
                <div className={`text-6xl font-extrabold ${isRolling ? 'animate-bounce text-yellow-400' : 'text-white'}`}>
                    {rollResult !== null ? rollResult : (isRolling ? '🎲' : '---')}
                </div>
            </div>

            {fairness && <FairnessDisplay data={fairness} game="Dice" />}
        </div>
    );
};

const SlotGame = ({ user, balance, setBalance, onSetMessage }) => {
    const [betAmount, setBetAmount] = useState(10);
    const [clientSeed, setClientSeed] = useState(crypto.randomUUID());
    const [result, setResult] = useState(['?', '?', '?']);
    const [isSpinning, setIsSpinning] = useState(false);
    const [fairness, setFairness] = useState(null);

    const handleSpin = async () => {
        if (!user || betAmount > balance || betAmount <= 0) {
            onSetMessage({ type: 'error', text: 'Invalid bet amount or insufficient balance.' });
            return;
        }
        setIsSpinning(true);
        setResult(['❓', '❓', '❓']);
        setFairness(null);
        playSound('slot_spin');

        try {
            const idToken = await user.getIdToken();
            const response = await fetch(`${API_URL}/api/game/slots`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({ betAmount, clientSeed })
            });

            const data = await response.json();
            if (data.success) {
                // Simulate spin animation
                const finalResult = data.result;
                setTimeout(() => { setResult([finalResult[0], '?', '?']); }, 500);
                setTimeout(() => { setResult([finalResult[0], finalResult[1], '?']); }, 1000);
                setTimeout(() => {
                    setResult(finalResult);
                    setBalance(data.newBalance);
                    setFairness(data.fairness);
                    onSetMessage({ type: data.payout > 0 ? 'success' : 'info', text: data.payout > 0 ? `JACKPOT! Payout: ${data.payout.toFixed(2)}` : 'No win. Spin again.' });
                    setIsSpinning(false);
                    playSound(data.payout > 0 ? 'jackpot' : 'slot_stop');
                    setClientSeed(crypto.randomUUID());
                }, 1500); // Animation duration
            } else {
                onSetMessage({ type: 'error', text: data.message || 'Slot spin failed.' });
                setIsSpinning(false);
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: 'Connection failed. Check server.' });
            setIsSpinning(false);
        }
    };

    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-gray-700 space-y-4">
            <h3 className="text-2xl font-bold text-blue-400">The Crypto Slot</h3>
            <p className="text-gray-400">Match 3 for x50. Match 2 for x2.</p>

            <div className="flex justify-center space-x-2 my-6">
                {result.map((icon, index) => (
                    <div
                        key={index}
                        className={`w-20 h-20 flex items-center justify-center text-4xl bg-gray-900 rounded-lg border-2 ${
                            isSpinning ? 'animate-spin-slow' : 'border-yellow-400'
                        }`}
                        style={{ animationDuration: `${1 + index * 0.2}s` }}
                    >
                        {icon}
                    </div>
                ))}
            </div>

            <input
                type="number"
                placeholder="Bet Amount"
                value={betAmount}
                onChange={(e) => setBetAmount(Math.max(1, parseInt(e.target.value) || 0))}
                className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:ring-blue-500"
                disabled={isSpinning}
            />

            <button
                onClick={handleSpin}
                disabled={isSpinning || betAmount > balance || betAmount <= 0}
                className="w-full py-3 bg-red-600 hover:bg-red-700 rounded-lg text-white font-semibold transition duration-300 disabled:opacity-50"
            >
                {isSpinning ? 'SPINNING...' : `SPIN for ${betAmount}`}
            </button>

            {fairness && <FairnessDisplay data={fairness} game="Slots" />}
        </div>
    );
};

const CrashGame = ({ user, balance, onSetMessage }) => {
    const [socket, setSocket] = useState(null);
    const [gameState, setGameState] = useState({ status: 'pending', multiplier: 1.00, roundId: null, timer: 10 });
    const [bet, setBet] = useState(0);
    const [currentBet, setCurrentBet] = useState(0); // Bet placed for current round
    const [clientSeed, setClientSeed] = useState(crypto.randomUUID());
    const [cashOutMultiplier, setCashOutMultiplier] = useState(null);

    const isRunning = gameState.status === 'running';
    const isBetting = gameState.status === 'betting';
    const hasBet = currentBet > 0;

    const handleConnect = useCallback(async () => {
        const newSocket = io(SOCKET_URL);
        newSocket.on('connect', async () => {
            console.log('Socket connected.');
            try {
                const idToken = await user.getIdToken();
                newSocket.emit('authenticate', idToken);
            } catch (e) {
                console.error("Failed to get ID token for socket auth.");
            }
        });

        newSocket.on('crashState', setGameState);
        newSocket.on('crashTimer', (timer) => setGameState(prev => ({ ...prev, timer })));
        newSocket.on('crashMultiplier', (multiplier) => setGameState(prev => ({ ...prev, multiplier })));
        newSocket.on('crashCrashed', (data) => {
            playSound('crash');
            setGameState(prev => ({ ...prev, status: 'crashed', multiplier: data.multiplier }));
            setCurrentBet(0); // Reset bet after crash
            setCashOutMultiplier(null);
            setClientSeed(crypto.randomUUID()); // New seed for next round
        });
        newSocket.on('betConfirmed', (success, message) => {
            if (!success) {
                onSetMessage({ type: 'error', text: message || 'Failed to place crash bet.' });
                setCurrentBet(0);
            } else {
                onSetMessage({ type: 'success', text: `Bet ${bet} placed!` });
                setCurrentBet(bet);
            }
        });
        newSocket.on('cashoutConfirmed', (multiplier) => {
            playSound('cashout');
            onSetMessage({ type: 'success', text: `Cashed out at ${multiplier.toFixed(2)}x!` });
            setCashOutMultiplier(multiplier);
        });
        newSocket.on('cashedOutUser', (data) => {
            console.log(`User ${data.userId} cashed out at ${data.multiplier}x`);
        });

        setSocket(newSocket);
    }, [user, onSetMessage]);

    useEffect(() => {
        if (user && !socket) {
            handleConnect();
        }
        return () => {
            if (socket) socket.disconnect();
        };
    }, [user, socket, handleConnect]);

    const handlePlaceBet = () => {
        if (!socket || !isBetting || hasBet) return;
        if (bet > balance || bet <= 0) {
            onSetMessage({ type: 'error', text: 'Invalid bet amount or insufficient balance.' });
            return;
        }
        socket.emit('crashBet', { betAmount: bet, clientSeed });
    };

    const handleCashOut = () => {
        if (!socket || !isRunning || !hasBet || cashOutMultiplier) return;
        socket.emit('crashCashout', gameState.multiplier);
    };

    const multiplierStyle = isRunning ? 'text-green-400 animate-pulse' : gameState.status === 'crashed' ? 'text-red-500' : 'text-yellow-400';

    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-gray-700 space-y-4">
            <h3 className="text-2xl font-bold text-blue-400">Crash Game (Real-time)</h3>
            <div className="text-center my-8">
                <div className={`text-7xl font-extrabold transition-colors duration-100 ${multiplierStyle}`}>
                    {gameState.multiplier.toFixed(2)}x
                </div>
                <div className={`mt-2 text-lg font-semibold ${isBetting ? 'text-yellow-500' : isRunning ? 'text-green-500' : gameState.status === 'crashed' ? 'text-red-500' : 'text-gray-400'}`}>
                    {isBetting ? `BETTING STARTS IN: ${gameState.timer}s` :
                     isRunning ? 'GAME IS RUNNING' :
                     gameState.status === 'crashed' ? `CRASHED @ ${gameState.multiplier.toFixed(2)}x` :
                     'ROUND PENDING...'}
                </div>
            </div>

            <div className="flex space-x-4">
                <input
                    type="number"
                    placeholder="Bet Amount"
                    value={bet}
                    onChange={(e) => setBet(Math.max(1, parseInt(e.target.value) || 0))}
                    className="flex-1 p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:ring-blue-500"
                    disabled={!isBetting || hasBet}
                />
                {isBetting && !hasBet && (
                    <button
                        onClick={handlePlaceBet}
                        disabled={!isBetting || hasBet || bet > balance || bet <= 0}
                        className="w-1/3 py-3 bg-blue-600 hover:bg-blue-700 rounded-lg text-white font-semibold transition duration-300 disabled:opacity-50"
                    >
                        Place Bet
                    </button>
                )}
                {isRunning && hasBet && !cashOutMultiplier && (
                    <button
                        onClick={handleCashOut}
                        className="w-1/3 py-3 bg-yellow-500 hover:bg-yellow-600 rounded-lg text-gray-900 font-semibold transition duration-300 animate-pulse"
                    >
                        Cash Out @ {gameState.multiplier.toFixed(2)}x
                    </button>
                )}
                {isRunning && hasBet && cashOutMultiplier && (
                    <div className="w-1/3 py-3 text-center bg-green-700 rounded-lg text-white font-semibold">
                        Cashed Out: {cashOutMultiplier.toFixed(2)}x
                    </div>
                )}
            </div>

            <p className="text-sm text-gray-400">Current Round ID (for fairness): **{gameState.roundId}**</p>
            <p className="text-sm text-gray-400">Your Client Seed: **{clientSeed}**</p>
        </div>
    );
};


// --- Transaction/Admin Components ---

const TransactionHistory = ({ user }) => {
    const [transactions, setTransactions] = useState([]);

    useEffect(() => {
        if (!user) return;
        const q = query(
            collection(db, `artifacts/${APP_ID}/users/${user.uid}/transactions`),
            orderBy('timestamp', 'desc'),
            limit(20)
        );
        const unsubscribe = onSnapshot(q, (snapshot) => {
            setTransactions(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        });
        return () => unsubscribe();
    }, [user]);

    const formatTx = (tx) => {
        const date = tx.timestamp?.toDate().toLocaleTimeString() || 'N/A';
        let status = tx.status || '';
        let color = 'text-gray-400';

        if (tx.type.includes('bet')) {
            color = tx.netChange >= 0 ? 'text-green-400' : 'text-red-400';
            const change = tx.netChange > 0 ? `+${tx.netChange.toFixed(2)}` : `${tx.netChange.toFixed(2)}`;
            return <span className={color}>{date} | {tx.game.toUpperCase()}: {change}</span>;
        }
        if (tx.type.includes('deposit')) {
            status = status.toUpperCase();
            color = status === 'APPROVED' ? 'text-blue-400' : 'text-yellow-400';
            return <span className={color}>{date} | DEPOSIT REQUEST ({status}): +{tx.amount.toFixed(2)}</span>;
        }
        if (tx.type.includes('withdrawal')) {
            status = status.toUpperCase();
            color = status === 'PENDING' ? 'text-yellow-400' : 'text-red-400';
            return <span className={color}>{date} | WITHDRAWAL ({status}): -{Math.abs(tx.amount).toFixed(2)}</span>;
        }
        return <span className={color}>{date} | {tx.type}</span>;
    };

    return (
        <div className="space-y-4">
            <h3 className="text-2xl font-bold text-yellow-400">Recent Activity</h3>
            <div className="bg-gray-700 p-4 rounded-lg h-96 overflow-y-auto">
                {transactions.length === 0 && <p className="text-gray-500">No transactions yet.</p>}
                {transactions.map(tx => (
                    <div key={tx.id} className="border-b border-gray-600 py-2 text-sm">
                        {formatTx(tx)}
                    </div>
                ))}
            </div>
        </div>
    );
};

const DepositWithdraw = ({ user, balance, onSetMessage, setBalance }) => {
    const [isDeposit, setIsDeposit] = useState(true);
    const [amount, setAmount] = useState(100);
    const [network, setNetwork] = useState('BSC USDT BEP20');
    const [txHash, setTxHash] = useState('');
    const [address, setAddress] = useState('');
    const [loading, setLoading] = useState(false);

    const handleRequest = async () => {
        if (!user || amount <= 0 || (isDeposit && !txHash) || (!isDeposit && !address)) {
            onSetMessage({ type: 'error', text: 'Please fill all required fields.' });
            return;
        }
        if (!isDeposit && amount > balance) {
            onSetMessage({ type: 'error', text: 'Insufficient balance for withdrawal.' });
            return;
        }

        setLoading(true);
        try {
            const idToken = await user.getIdToken();
            const endpoint = isDeposit ? 'deposit' : 'withdraw';
            const body = isDeposit
                ? { txHash, network, amount }
                : { amount, network, address };

            const response = await fetch(`${API_URL}/api/transaction/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${idToken}` },
                body: JSON.stringify(body)
            });

            const data = await response.json();
            if (data.success) {
                onSetMessage({ type: 'success', text: data.message });
                // For withdrawal, balance is already deducted server-side and updated via listener
                // For deposit, balance is updated on admin approval
                setTxHash('');
                setAddress('');
            } else {
                onSetMessage({ type: 'error', text: data.message || 'Request failed.' });
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: 'Connection failed.' });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-gray-700 space-y-6">
            <div className="flex justify-center mb-4">
                <button
                    onClick={() => setIsDeposit(true)}
                    className={`px-6 py-2 rounded-l-lg font-semibold transition ${isDeposit ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400'}`}
                >
                    Deposit
                </button>
                <button
                    onClick={() => setIsDeposit(false)}
                    className={`px-6 py-2 rounded-r-lg font-semibold transition ${!isDeposit ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400'}`}
                >
                    Withdraw
                </button>
            </div>

            <h3 className="text-xl font-bold text-white">{isDeposit ? 'Manual Deposit Request' : 'Manual Withdrawal Request'}</h3>

            {isDeposit && (
                <div className="border border-green-500/50 p-4 rounded-lg bg-gray-900/50">
                    <p className="text-lg font-bold text-green-400">Deposit Instructions:</p>
                    <p className="text-sm text-gray-300">1. Send **USDT** (minimum 10) to the address below.</p>
                    <p className="text-sm text-gray-300">2. Select the network used in the dropdown.</p>
                    <p className="text-sm text-gray-300">3. Copy and paste the transaction hash (TxID) below.</p>

                    <div className="mt-4 p-3 bg-gray-700 rounded-lg text-sm break-all">
                        <p className="text-blue-400 font-mono">{DEPOSIT_ADDRESSES[network].address}</p>
                    </div>
                    <img src={DEPOSIT_ADDRESSES[network].qr} alt="Deposit QR Code" className="w-24 h-24 mx-auto my-2 rounded-md" />

                    <input
                        type="text"
                        placeholder="Transaction Hash (TxID)"
                        value={txHash}
                        onChange={(e) => setTxHash(e.target.value)}
                        className="w-full mt-4 p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600"
                        required
                    />
                </div>
            )}

            {!isDeposit && (
                <input
                    type="text"
                    placeholder="Your Crypto Withdrawal Address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600"
                    required
                />
            )}

            <input
                type="number"
                placeholder="Amount (USD)"
                value={amount}
                onChange={(e) => setAmount(Math.max(1, parseInt(e.target.value) || 0))}
                className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600"
                required
            />
            <select
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                className="w-full p-3 rounded-lg bg-gray-700 text-gray-100 border border-gray-600"
                required
            >
                {Object.keys(DEPOSIT_ADDRESSES).map(net => <option key={net} value={net}>{net}</option>)}
            </select>

            <button
                onClick={handleRequest}
                disabled={loading || (isDeposit ? !txHash : !address)}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 rounded-lg text-white font-semibold transition duration-300 disabled:opacity-50"
            >
                {loading ? 'Submitting...' : isDeposit ? 'Submit Deposit Request' : 'Submit Withdrawal Request'}
            </button>
        </div>
    );
};

const FairnessDisplay = ({ data, game }) => (
    <div className="mt-6 p-4 bg-gray-900 rounded-lg border border-yellow-500/50 text-sm space-y-2">
        <h4 className="font-bold text-yellow-400">Provably Fair Audit ({game})</h4>
        <p className="text-gray-300"><span className="font-mono text-xs text-yellow-200">Server Seed:</span> {data.serverSeed.substring(0, 10)}... (revealed next round)</p>
        <p className="text-gray-300"><span className="font-mono text-xs text-yellow-200">Client Seed:</span> {data.clientSeed.substring(0, 10)}...</p>
        <p className="text-gray-300"><span className="font-mono text-xs text-yellow-200">Nonce/Round:</span> {data.nonce}</p>
        <p className="text-gray-300"><span className="font-mono text-xs text-yellow-200">Result Hash:</span> {data.resultHash.substring(0, 15)}...</p>
        <p className="text-xs text-red-300 mt-2">To verify, use a tool to recompute the outcome using the `Server Seed`, your `Client Seed`, and `Nonce`.</p>
    </div>
);

const FairnessTab = () => (
    <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-gray-700 space-y-4">
        <h3 className="text-3xl font-bold text-green-400">Provable Fairness</h3>
        <p className="text-gray-300">We use a transparent system to ensure all game outcomes are verifiable.</p>
        <div className="bg-gray-900 p-4 rounded-lg space-y-3">
            <h4 className="text-xl font-semibold text-white">How it Works:</h4>
            <ul className="list-disc list-inside text-gray-400 space-y-1">
                <li>**Server Seed (Secret):** A randomly generated, hashed seed determined by the server before the round starts.</li>
                <li>**Client Seed (User):** A seed you provide before the bet. You can change this anytime.</li>
                <li>**Nonce (Increment):** A counter that increases with every bet you make.</li>
                <li>**Result Hash (Output):** The final outcome is calculated using `HMAC_SHA256(ServerSeed, ClientSeed + Nonce)`.</li>
            </ul>
            <p className="text-sm text-red-300">After each round, the Server Seed is revealed, allowing you to re-run the calculation and verify the result independently.</p>
        </div>
        <p className="text-center text-gray-500">View recent game records in the transaction tab to find seeds for auditing.</p>
    </div>
);

const AdminPanel = ({ user, onSetMessage }) => {
    const [tab, setTab] = useState('pending');
    const [data, setData] = useState({ deposits: [], withdrawals: [] });
    const [loading, setLoading] = useState(false);

    const fetchData = useCallback(async () => {
        if (!user) return;
        setLoading(true);
        try {
            const idToken = await user.getIdToken();
            const response = await fetch(`${API_URL}/api/admin/pending-transactions`, {
                headers: { 'Authorization': `Bearer ${idToken}` }
            });
            const result = await response.json();
            if (response.ok) {
                setData(result);
            } else {
                onSetMessage({ type: 'error', text: result.message || 'Failed to fetch admin data.' });
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: 'Admin connection error.' });
        } finally {
            setLoading(false);
        }
    }, [user, onSetMessage]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleAction = async (id, type, action) => {
        const adminTxHash = prompt("Enter the on-chain transaction hash for this action:");
        if (!adminTxHash) return;

        try {
            const idToken = await user.getIdToken();
            const endpoint = action === 'approve' && type === 'deposit'
                ? 'approve-deposit'
                : action === 'approve' && type === 'withdrawal'
                ? 'approve-withdrawal'
                : null;

            if (!endpoint) return;

            const body = type === 'deposit'
                ? { depositId: id, adminTxHash, note: 'Approved' }
                : { withdrawalId: id, adminTxHash, note: 'Processed' };

            const response = await fetch(`${API_URL}/api/admin/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${idToken}` },
                body: JSON.stringify(body)
            });

            const result = await response.json();
            if (response.ok) {
                onSetMessage({ type: 'success', text: result.message });
                fetchData(); // Refresh data
            } else {
                onSetMessage({ type: 'error', text: result.message || 'Action failed.' });
            }
        } catch (error) {
            onSetMessage({ type: 'error', text: 'API call failed.' });
        }
    };

    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-lg border border-red-700 space-y-4">
            <h3 className="text-3xl font-bold text-red-500">ADMIN CONTROL PANEL</h3>
            <div className="flex space-x-2 border-b border-gray-700 pb-2">
                {['pending', 'users', 'analytics'].map(t => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={`px-4 py-2 rounded-t-lg font-semibold transition ${tab === t ? 'bg-red-700 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                    >
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                ))}
            </div>

            {loading && <p className="text-center text-gray-400">Loading admin data...</p>}

            {tab === 'pending' && (
                <div className="space-y-6">
                    <h4 className="text-xl font-bold text-yellow-400">Pending Deposits ({data.deposits.length})</h4>
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                        {data.deposits.map(d => (
                            <div key={d.id} className="p-3 bg-gray-700 rounded-lg flex justify-between items-center text-sm">
                                <div>
                                    <p className="font-semibold text-white">{d.email} requested **+{d.amount}**</p>
                                    <p className="text-gray-400 text-xs">Hash: {d.txHash.substring(0, 20)}... | Network: {d.network}</p>
                                </div>
                                <button onClick={() => handleAction(d.id, 'deposit', 'approve')} className="ml-4 px-3 py-1 bg-green-600 rounded-lg text-white text-xs hover:bg-green-700">
                                    Approve
                                </button>
                            </div>
                        ))}
                    </div>

                    <h4 className="text-xl font-bold text-yellow-400">Pending Withdrawals ({data.withdrawals.length})</h4>
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                        {data.withdrawals.map(w => (
                            <div key={w.id} className="p-3 bg-gray-700 rounded-lg flex justify-between items-center text-sm">
                                <div>
                                    <p className="font-semibold text-white">{w.email} requests **-{w.amount}**</p>
                                    <p className="text-gray-400 text-xs">Address: {w.address.substring(0, 20)}... | Network: {w.network}</p>
                                </div>
                                <button onClick={() => handleAction(w.id, 'withdrawal', 'approve')} className="ml-4 px-3 py-1 bg-green-600 rounded-lg text-white text-xs hover:bg-green-700">
                                    Process
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {/* Implement users/analytics tabs with Firestore queries if needed */}
            {tab === 'users' && <p className="text-gray-400">User management is not yet implemented. Use the Firebase Console for banning/claims.</p>}
            {tab === 'analytics' && <p className="text-gray-400">Analytics require extensive server-side aggregation (MapReduce/BigQuery). Currently, view data directly in Firestore.</p>}
        </div>
    );
};

// --- 3. MAIN APP COMPONENT ---

const App = () => {
    const { user, balance, isAdmin, isAuthReady } = useAuthAndData();
    const [activeTab, setActiveTab] = useState('Dice');
    const [message, setMessage] = useState(null);

    const handleLogout = async () => {
        try {
            await signOut(auth);
            setMessage({ type: 'info', text: 'You have been logged out.' });
        } catch (error) {
            setMessage({ type: 'error', text: 'Failed to log out.' });
        }
    };

    const renderContent = () => {
        if (!user) return <AuthScreen onSetMessage={setMessage} />;

        const tabMap = {
            'Dice': <DiceGame user={user} balance={balance} setBalance={() => {}} onSetMessage={setMessage} />,
            'Slots': <SlotGame user={user} balance={balance} setBalance={() => {}} onSetMessage={setMessage} />,
            'Crash': <CrashGame user={user} balance={balance} onSetMessage={setMessage} />,
            'Transactions': <TransactionHistory user={user} />,
            'Fairness': <FairnessTab />,
            'Settings': <div className="text-center text-gray-300 p-8">Settings placeholder.</div>,
            'Admin': <AdminPanel user={user} onSetMessage={setMessage} />,
        };

        return (
            <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8">
                {/* Tab Navigation */}
                <div className="flex flex-wrap gap-2 md:gap-4 border-b border-gray-700 pb-2">
                    {['Dice', 'Slots', 'Crash', 'Transactions', 'Fairness', 'Settings'].map(tab => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`px-4 py-2 rounded-lg font-semibold transition ${
                                activeTab === tab ? 'bg-blue-600 text-white shadow-md shadow-blue-500/50' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                            }`}
                        >
                            {tab}
                        </button>
                    ))}
                    {isAdmin && (
                        <button
                            onClick={() => setActiveTab('Admin')}
                            className={`px-4 py-2 rounded-lg font-semibold transition ${
                                activeTab === 'Admin' ? 'bg-red-600 text-white shadow-md shadow-red-500/50' : 'bg-gray-700 text-red-500 hover:bg-gray-600'
                            }`}
                        >
                            Admin
                        </button>
                    )}
                </div>

                {/* Tab Content */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    {/* Main Content Area */}
                    <div className={`${activeTab === 'Transactions' || activeTab === 'Fairness' || activeTab === 'Settings' || activeTab === 'Admin' ? 'lg:col-span-3' : 'lg:col-span-2'}`}>
                        {tabMap[activeTab]}
                    </div>

                    {/* Deposit/Withdrawal Sidebar (Only visible on game tabs) */}
                    {['Dice', 'Slots', 'Crash'].includes(activeTab) && (
                         <div className="lg:col-span-1">
                            <DepositWithdraw user={user} balance={balance} onSetMessage={setMessage} setBalance={() => {}} />
                        </div>
                    )}
                </div>
            </div>
        );
    };

    if (!isAuthReady) {
        return <div className="min-h-screen flex items-center justify-center bg-gray-900 text-blue-400 text-xl">Loading authentication...</div>;
    }

    return (
        <div className="min-h-screen bg-gray-900 font-sans text-white">
            {/* Navbar */}
            <nav className="bg-gray-800 shadow-xl border-b border-gray-700/50">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex justify-between items-center h-16">
                        <div className="flex-shrink-0">
                            <span className="text-3xl font-extrabold text-blue-500">The Nexus Casino</span>
                        </div>
                        {user && (
                            <div className="flex items-center space-x-4">
                                <div className="text-lg font-bold bg-yellow-900/50 p-2 rounded-lg border border-yellow-500/50">
                                    Balance: <span className="text-yellow-400">{balance.toFixed(2)}</span>
                                </div>
                                <div className="text-sm text-gray-400">
                                    {user.email} {isAdmin && <span className="text-red-500 font-bold ml-1">(ADMIN)</span>}
                                </div>
                                <button
                                    onClick={handleLogout}
                                    className="px-3 py-1 bg-red-600 hover:bg-red-700 rounded-lg text-white text-sm font-semibold transition duration-200"
                                >
                                    Logout
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </nav>

            {/* Message Bar */}
            {message && (
                <div
                    className={`p-3 text-center font-medium ${
                        message.type === 'error' ? 'bg-red-900 text-red-300' :
                        message.type === 'success' ? 'bg-green-900 text-green-300' :
                        'bg-blue-900 text-blue-300'
                    }`}
                    onClick={() => setMessage(null)} // Dismiss on click
                >
                    {message.text}
                </div>
            )}

            {/* Main Content */}
            {renderContent()}

            {/* Tailwind classes for animation */}
            <style jsx global>{`
                @keyframes spin-slow {
                    0% { transform: translateY(0) rotate(0deg); }
                    25% { transform: translateY(-10px) rotate(90deg); }
                    50% { transform: translateY(0) rotate(180deg); }
                    75% { transform: translateY(10px) rotate(270deg); }
                    100% { transform: translateY(0) rotate(360deg); }
                }
                .animate-spin-slow {
                    animation: spin-slow 0.3s ease-in-out infinite alternate;
                }
            `}</style>
        </div>
    );
};

// Export App as default
export default App;
