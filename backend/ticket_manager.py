import sqlite3
from datetime import datetime
#we gonna save the user query in this file (good practice for small data things to store)
DB_FILE = "human_tickets.sqlite"

def init_ticket_system():
    """Creates the ticket table if it doesn't exist yet."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS escalated_tickets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            user_question TEXT NOT NULL,
            status TEXT DEFAULT 'Pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    conn.commit()
    conn.close()

def save_escalated_ticket(session_id: str, question: str):
    """Saves a failed AI question to the database for human review."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO escalated_tickets (session_id, user_question)
        VALUES (?, ?)
    ''', (session_id, question))
    conn.commit()
    conn.close()
    print(f"Ticket saved for human review: {session_id}")


def get_all_pending_tickets():
    """Fetches all tickets with a 'Pending' status from the database."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, session_id, user_question, status, created_at 
        FROM escalated_tickets 
        WHERE status = 'Pending'
    ''')
    rows = cursor.fetchall()
    conn.close()
    
    # Convert the raw SQL rows into a clean list of dictionaries
    tickets = []
    for row in rows:
        tickets.append({
            "id": row[0],
            "session_id": row[1],
            "question": row[2],
            "status": row[3],
            "created_at": row[4]
        })
    return tickets

def mark_ticket_resolved(ticket_id: int):
    """Updates a ticket's status from Pending to Resolved."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute('''
        UPDATE escalated_tickets 
        SET status = 'Resolved' 
        WHERE id = ?
    ''', (ticket_id,))
    
    # Check if a row was actually updated
    rows_affected = cursor.rowcount
    conn.commit()
    conn.close()
    
    return rows_affected > 0