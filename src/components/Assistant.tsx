'use client';

import { useRef, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const SUGGESTIONS: Record<SessionUser['role'], string[]> = {
  admin: [
    'How many students are enrolled?',
    'What is the total fee due?',
    "What is today's attendance?",
    'How many leave requests are pending?',
    'What exams are coming up?',
    'How do I record a fee payment?',
  ],
  teacher: [
    "What is today's attendance in my classes?",
    'How many students are in my classes?',
    'What is my timetable today?',
    'How do I mark attendance?',
    'How do I apply for leave?',
    'What online classes are scheduled?',
  ],
  student: [
    'What is my fee due?',
    'What is my attendance percentage?',
    'What are my latest results?',
    'What is my timetable today?',
    'How do I apply for leave?',
    'What online classes are scheduled?',
  ],
  parent: [
    'What is the total fee due for my children?',
    "What is my child's attendance?",
    "What are my child's latest results?",
    'How do I apply for leave for my child?',
    'What online classes are scheduled?',
  ],
};

export default function Assistant({ user }: { user: SessionUser }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content:
        'Hello! I am your AI Assistant. Ask me about fees, attendance, results, timetable, leaves, or online classes.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || loading) return;
    setError('');
    const history = [...messages, { role: 'user' as const, content: q }];
    setMessages(history);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: history.slice(-12) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'The assistant could not answer. Please try again.');
        return;
      }
      setMessages([...history, { role: 'assistant', content: data.answer }]);
    } catch {
      setError('Could not reach the assistant. Please try again.');
    } finally {
      setLoading(false);
      requestAnimationFrame(() => {
        bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
      });
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    ask(input);
  }

  return (
    <>
      <button type="button" className="chat-fab" onClick={() => setOpen((v) => !v)}>
        AI Assistant
      </button>
      {open && (
        <div className="chat-panel">
          <div className="chat-head">
            <span>AI Assistant</span>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="chat-body" ref={bodyRef}>
            {messages.map((m, i) => (
              <div key={i} className={`chat-msg ${m.role === 'user' ? 'user' : 'ai'}`}>
                {m.content}
              </div>
            ))}
            {loading && <div className="chat-msg ai">Thinking…</div>}
            {error && <div className="error">{error}</div>}
            <div>
              {SUGGESTIONS[user.role].map((s) => (
                <button key={s} type="button" className="chat-chip" onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <form className="chat-input" onSubmit={onSubmit}>
            <input
              className="input"
              type="text"
              placeholder="Ask a question…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
            />
            <button className="btn btn-sm" type="submit" disabled={loading || !input.trim()}>
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
