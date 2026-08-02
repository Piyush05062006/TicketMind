# 🎫 TicketMind: AI-Powered Helpdesk Resolution System
(can collaborate with any company for ticket query resolution of user)

TicketMind is a full-stack, AI-driven customer support platform. It acts as a smart filter for helpdesk tickets, using a Retrieval-Augmented Generation (RAG) AI to instantly resolve user queries based on company policy documents. If the AI cannot resolve the issue confidently, it seamlessly escalates the ticket to a human admin via a robust Node.js/MySQL backend.

## 🏗️ System Architecture

TicketMind separates the AI processing from standard database operations to ensure scalability and security:

1. **Frontend (React):** Users submit tickets via a secure dashboard.
2. **AI Service (FastAPI/LangGraph):** The request bypasses the database and goes straight to the AI. It uses FAISS vector search to read PDF knowledge bases. If it knows the answer, it responds instantly.
3. **Backend Engine (Node.js/Express):** If the AI is unsure, the frontend securely forwards the ticket with a JWT token to the backend, which logs the "Open" ticket into a MySQL database for human review.

## 💻 Tech Stack

* **Frontend:** React (Vite), CSS, JWT stored in LocalStorage
* **Backend:** Node.js, Express.js, JWT Authentication
* **AI & Machine Learning:** Python, FastAPI, LangGraph, FAISS (Vector Database), HuggingFace Embeddings, Groq LLM (Llama 3)
* **Database:** MySQL

## ✨ Key Features

* **Instant AI Auto-Resolution:** Vector-based RAG architecture reads company PDFs to solve tickets without human intervention.
* **Smart Escalation Pipeline:** Automatic detection of edge cases to route complex issues to human admins.
* **Role-Based Access Control:** Distinct UI dashboards for regular users and support admins.
* **Secure Authentication:** JWT-based user sessions (Email OTP verification coming soon).

## 🚀 Local Setup & Installation

Because TicketMind uses a microservices architecture, you will need to run three separate servers.

### 1. Prerequisites

* Node.js & npm
* Python 3.10+
* MySQL Server running locally

### 2. Database Setup

Check the `.env.example` file.

### 3. Environment Variables

You will need to set up two `.env` files based on the provided `.env.example` templates.

### 4. Running the Application

Open three separate terminal windows:

**Terminal 1: The AI Service (Port 8000)**
\`\`\`bash
     1)cd ai-service    
    2)pip install -r requirements.txt
    3)uvicorn main:app --reload
\`\`\`

**Terminal 2: The Node Backend (Port 5000)**
\`\`\`bash
   1)cd backend
   2)npm install
   3)npm start
\`\`\`

**Terminal 3: The React Frontend (Port 5173)**
\`\`\`bash
   1)cd frontend
   2)npm install
   3)npm run dev
\`\`\`
