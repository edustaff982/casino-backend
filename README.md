The Nexus Casino: Secure & Provably Fair Gaming Platform

This project implements a secure, server-authoritative online casino using a modern technology stack. All game logic runs server-side to ensure fairness and prevent client tampering.

🚀 Project Stack

Frontend: React (JSX) with Tailwind CSS (for a futuristic, responsive dark mode UI).

Backend: Node.js + Express with Socket.io (for real-time Crash game).

Database & Auth: Firebase (Authentication and Firestore).

⚙️ Setup & Installation

1. Firebase Setup

The following configuration is used throughout the project.

const firebaseConfig = {
    apiKey: "AIzaSyCwZNDvxJpUP0cO9OnEDIJNLJo8W1Tg304",
    authDomain: "casio-81b69.firebaseapp.com",
    projectId: "casio-81b69",
    storageBucket: "casio-81b69.firebasestorage.app",
    messagingSenderId: "669282925715",
    appId: "1:669282925715:web:6c447e3d16f38de03fe166",
    measurementId: "G-HVWRPLMSL8"
};


Crucial Step: Firebase Admin Service Account

The backend (server.js) requires the Firebase Admin SDK to verify user tokens, write securely to Firestore, and manage users. You must generate a Service Account Key from your Firebase Project Settings.

Go to your Firebase Project Console.

Navigate to Project Settings > Service Accounts.

Click Generate new private key and download the JSON file.

Security Warning: This file contains your private credentials and must be kept secret.

2. Backend Installation (Node.js/Express)

Create a folder for the project: mkdir nexus-casino && cd nexus-casino

Create a sub-folder for the backend: mkdir backend && cd backend

Save the server.js content into backend/server.js.

Initialize a Node.js project: npm init -y

Install dependencies:

npm install express socket.io firebase-admin cors


Create a file named .env in the backend directory to store your environment variables:

# --- REQUIRED ---
# The JSON content of your downloaded Firebase Service Account key,
# serialized into a single line string (escape quotes if necessary) or directly pasted.
FIREBASE_SERVICE_ACCOUNT_KEY='{ "type": "service_account", "project_id": "casio-81b69", ... }'

# The URL where your frontend will be hosted (e.g., Netlify URL)
FRONTEND_URL='http://localhost:3000' 

# Recommended for deployment (e.g., Render/Google Cloud Run)
PORT=8080 


Run the server (you may need a package like dotenv to load the .env file for local testing):

node server.js


3. Frontend Installation (React)

In your project root (nexus-casino), save the App.jsx content into a file, perhaps as src/App.jsx within a standard React project structure.

This file uses Tailwind CSS classes. Ensure your hosting environment (e.g., Next.js or a simple React app with Tailwind setup) is configured to process these classes.

4. Database Security Rules

Save the firestore.rules content into a file named firestore.rules.

Deploy the rules using the Firebase CLI:

firebase deploy --only firestore:rules


⭐ Granting Admin Access (CRITICAL)

Per your requirement, only jcfaissal1@gmail.com must have admin privileges. This is enforced by a Firebase Custom Claim checked server-side.

You must perform these steps via the Firebase CLI:

Ensure you have the Firebase CLI installed and logged in: firebase login

Find the User ID (UID) for the admin email:

firebase auth:list --json | grep jcfaissal1@gmail.com
# Example output: "uid": "xxxxxxxxxxxxxxxxxxxxxxx"
# Copy this UID.


Set the custom admin claim using the UID you just found:

firebase auth:set-custom-user-claims <ADMIN_UID> '{"admin": true}'


The server.js will now recognize this user as an administrator after they log in and receive a new ID token.

🔒 Security & Fairness Verification

Provably Fair Mechanism

The server uses the following formula for every game result:


$$\text{Result} = \text{HMAC-SHA256}(\text{Server Seed}, \text{Client Seed} + \text{Nonce})$$

Server Seed: Secretly generated and stored by the server before the round starts.

Client Seed: Provided by the user. You can change this in the game UI.

Nonce: An incrementing counter (or round ID) ensuring unique outcomes.

After the game is complete, the Server Seed is revealed, allowing you to re-verify the game outcome using any third-party HMAC-SHA256 calculator.

💰 Deposit & Withdrawal Instructions

The system is designed for manual, off-chain approval, emphasizing security and due diligence.

Deposit Workflow

User transfers funds to the specified address:

BSC USDT BEP20: 0xfdae64afad697024fd31da918d38f59f6b

TRC20 (TRON): TJRaEJZJxmBGhY5pBcyqEdQTMnpF2BsDU4

User submits a request on the frontend with the Tx Hash and Network.

The request is stored in /public/data/pending_deposits.

Admin Action (via Admin Panel): The admin reviews the request, verifies the transaction on-chain, and uses the Approve button to credit the user's balance and record the approval's Admin Tx Hash.

Withdrawal Workflow

User requests a withdrawal amount and address.

The amount is immediately deducted from their demo balance, and the request is stored in /public/data/pending_withdrawals.

Admin Action (via Admin Panel): The admin physically sends the funds to the user's address off-platform.

The admin uses the Process button, entering the on-chain transaction hash of the outgoing payment, and the request is marked as complete.