import os
import shutil
import httpx # Required to communicate with your Node.js backend
from typing import TypedDict, Optional, Annotated
from pydantic import BaseModel
import operator
from contextlib import asynccontextmanager

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from langchain_community.embeddings import HuggingFaceEmbeddings
from langchain_community.vectorstores import FAISS
from langchain_community.document_loaders import PyPDFLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_groq import ChatGroq
from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver
from dotenv import load_dotenv

load_dotenv()

print("Loading HuggingFace Embedding Model...")
embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")

llm = ChatGroq(model_name="llama-3.3-70b-versatile", api_key=os.getenv('GROQ_API_KEY'))
vector_store: Optional[FAISS] = None

# Your Node.js API URL
NODE_BACKEND_URL = "http://localhost:5000"

@asynccontextmanager
async def lifespan(app: FastAPI):
    global vector_store
    

    pdf_path = "../amazon_merged_sample.pdf"
    
    print(f"Attempting to auto-load knowledge base from: {pdf_path}")
    
    if os.path.exists(pdf_path):
        try:
            loader = PyPDFLoader(pdf_path)
            docs = loader.load()
            text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
            documents = text_splitter.split_documents(docs)
            
            vector_store = FAISS.from_documents(documents, embeddings)
            print(f" Successfully ingested {len(documents)} chunks from standard policy document!")
        except Exception as e:
            print(f" Failed to parse PDF: {e}")
    else:
        print(" Knowledge base PDF not found at root level. AI will start empty.")
        
    yield # This hands control over to the running API
    
    # Everything after the 'yield' happens on SHUTDOWN
    print("Shutting down AI Service...")

# Create the app and attach the lifespan
app = FastAPI(title="TicketMind LangGraph Agent", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# PHASE 1: DOCUMENT INGESTION (PDF -> FAISS)
@app.post("/api/ingest")
async def ingest_pdf(file: UploadFile = File(...)):
    """Upload a single PDF, chunk it, and store it in the FAISS vector database."""
    global vector_store
    
    if not file.filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="File must be a PDF.")

    temp_path = f"temp_{file.filename}"

    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        loader = PyPDFLoader(temp_path)
        docs = loader.load()
        text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
        documents = text_splitter.split_documents(docs)

        if vector_store is None:
            vector_store = FAISS.from_documents(documents, embeddings)
        else:
            vector_store.add_documents(documents)

        return {
            "status": "success",
            "message": f"Successfully ingested {file.filename} into vector memory!",
            "total_chunks_added": len(documents)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)

# PHASE 2: LANGGRAPH RAG WORKFLOW
class AgentState(TypedDict):
    question: str
    chat_history: Annotated[list[str], operator.add]
    context: str
    response: str
    should_escalate: bool

def retrieve_node(state: AgentState) -> AgentState:
    """Node 1: Retrieve context from FAISS database"""
    if vector_store is None:
        return {
            **state,
            "context": "",
            "should_escalate": True,
            "response": "Knowledge base not initialized. Please upload a reference document."
        }

    docs = vector_store.similarity_search(state["question"], k=3)
    context_text = "\n\n".join([d.page_content for d in docs])
    return {**state, "context": context_text}

def generate_response_node(state: AgentState) -> AgentState:
    """Node 2: Evaluate context and generate response using Groq"""
    if state.get("should_escalate") and not state["context"]:
        return state

    if not state["context"].strip():
        return {
            **state,
            "response": "I couldn't find relevant details in our knowledge base. Transferring to a human representative.",
            "should_escalate": True
        }

    history_text = "\n".join(state.get("chat_history", []))
    
    prompt = f"""You are TicketMind's AI support assistant. Answer the user strictly using the provided context AND the chat history.
If the context or history does not contain enough information to give a precise answer, reply with the exact word 'UNSURE'.

<chat_history>
{history_text}
</chat_history>

<context>
{state['context']}
</context>

User Question: {state['question']}"""

    ai_msg = llm.invoke(prompt)
    answer = ai_msg.content.strip()

    if "UNSURE" in answer:
        return {
            **state,
            "response": "I'm not completely certain based on our current documentation. Connecting you with a human agent.",
            "should_escalate": True,
            "chat_history": ["AI: Escalated to human."]
        }

    return {
        **state,
        "response": answer,
        "should_escalate": False,
        "chat_history": [f"AI: {answer}"]
    }

workflow = StateGraph(AgentState)
workflow.add_node("retrieve", retrieve_node)
workflow.add_node("generate", generate_response_node)

workflow.set_entry_point("retrieve")
workflow.add_edge("retrieve", "generate")
workflow.add_edge("generate", END)

memory = MemorySaver()
app_graph = workflow.compile(checkpointer=memory)

# PHASE 3: FRONTEND API COMMUNICATION
class QueryInput(BaseModel):
    question: str
    session_id: str = "default_user_123"  

@app.post("/api/chat")
async def process_ticket(req: QueryInput):
    initial_state: AgentState = {
        "question": req.question,
        "chat_history": [f"User: {req.question}"],
        "context": "",
        "response": "",
        "should_escalate": False
    }

    config = {"configurable": {"thread_id": req.session_id}}
    final_state = app_graph.invoke(initial_state, config=config)

    return {
        "answer": final_state["response"],
        "escalate_to_human": final_state["should_escalate"],
        "session_id": req.session_id
    }