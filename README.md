# Quvon — Post-Quantum Secure Collaboration Platform

Quvon is a real-time post-quantum secure communication and file-sharing platform designed to provide quantum-resistant encrypted collaboration using modern Post-Quantum Cryptography (PQC) algorithms.
<img width="1893" height="903" alt="image" src="https://github.com/user-attachments/assets/03242d32-3458-4e30-a2bd-ae43c33aa6e1" />
<img width="1892" height="896" alt="image" src="https://github.com/user-attachments/assets/017cac53-543c-4c2f-919d-9f05d225cfb8" />



The platform combines:

- ML-KEM (Kyber) for secure key exchange
- ML-DSA (Dilithium) for digital signatures
- AES-GCM for symmetric encryption
- Socket.IO for real-time communication
- MongoDB GridFS for encrypted file storage

Quvon ensures:

- Confidentiality
- Integrity
- Authenticity
- Secure key distribution
- Quantum-resistant communication

---

# What's in this version

- **Accounts:** email verification by link, login with 15-minute access tokens and rotating refresh tokens, forgot / reset / change password, account lockout after 10 failed logins, account deletion.
- **Access control:** every API route and socket event checks the signed-in user and their room membership on the server.
- **Keys:** a 12-word recovery phrase creates the ML-KEM-1024 and ML-DSA-87 key pairs on any device. The phrase is never stored. Private keys are kept encrypted in the browser (IndexedDB, non-extractable wrapping key).
- **Rooms:** join requests with owner approval, key fingerprints to compare, member removal with automatic room-key rotation, leave and delete room.
- **Messages and files:** AES-256-GCM, ML-DSA-87 signatures bound to room, sender, key version and time; file signatures cover the encrypted bytes and are checked before download.
- **Real time:** Socket.IO events for messages, files, join requests and membership changes. No polling.
- **Operations:** paginated APIs, MongoDB indexes, rate limits, JSON logs, `/health` and `/ready`, Docker image, CI, unit and end-to-end tests.

# Run locally

**Requirements:** Python 3.12+, Node 20+, and MongoDB (local, Docker, or a free Atlas cluster).

```bash
# 1. Database (skip if you use Atlas)
docker run -d --name quvon-mongo -p 27017:27017 mongo:7

# 2. Backend
cd backend
python -m venv venv
venv\Scripts\activate            # Windows   (macOS/Linux: source venv/bin/activate)
pip install -r requirements-dev.txt
copy .env.example .env           # macOS/Linux: cp .env.example .env
python app.py                    # http://localhost:5000

# 3. Frontend (new terminal)
cd frontend
npm install
copy .env.example .env.development.local
npm run dev                      # http://localhost:5173
```

With `EMAIL_PROVIDER=console`, verification and reset links are printed in the backend terminal.

Or run everything (website, API, database) in Docker: `docker compose up --build`, then open http://localhost:8080.

# Tests

```bash
cd backend && python -m pytest -q                  # API, auth, rooms, sockets, files
python backend/tests/e2e_server.py &                # API with an in-memory database
cd frontend && npm run test:e2e                     # real browser crypto against the real API
```

# Deploy for free

See **[DEPLOYMENT.md](DEPLOYMENT.md)**: Vercel (frontend) + Render (API) + MongoDB Atlas (database) + Brevo or Resend (email).

# Project structure

```
backend/
  quvon/            app factory, config, security, validation, sockets
    routes/         auth, rooms + join requests, messages, files, users, health
    services/       email, access checks, room helpers
  tests/            pytest suite + end-to-end server
  Dockerfile, gunicorn.conf.py, wsgi.py, app.py (local dev)
frontend/
  src/lib/          crypto, key vault, keyring, public-key pinning, signature worker
  src/services/     API client with token refresh, session, socket
  src/pages/        Login, Register, account pages, Dashboard, RoomPortal, ChatRoom
  tests/e2e.test.js end-to-end crypto test
render.yaml         Render blueprint for the API
.github/workflows/  CI
```

# Author

Pranav Prajapti

M.Tech Cyber Security  
DIAT Pune

---

# License

This project is developed for educational and research purposes.
