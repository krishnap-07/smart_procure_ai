import React, { useState, useRef, useEffect } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Button } from '../design-system/components/Button';
import { Avatar } from '../design-system/components/Avatar';
import {
  Sparkles,
  Send,
  Plus,
  Trash2,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { copilotApi } from '../services/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  tableData?: { headers: string[]; rows: string[][] };
  actionButtons?: { label: string; path?: string }[];
}

export const Copilot: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q');

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-1',
      role: 'assistant',
      content:
        'Hello! Ask me anything about this project — low stock items, purchase orders, suppliers, prices, or risks. I answer using your live project database.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputValue, setInputValue] = useState(initialQuery || '');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  useEffect(() => {
    if (initialQuery) {
      handleSendMessage(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? inputValue).trim();
    if (!text || isTyping) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInputValue('');
    setIsTyping(true);

    try {
      const res = await copilotApi.chat(text);
      const reply: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        tableData: res.table || undefined,
        actionButtons: res.action ? [{ label: res.action.label, path: res.action.path }] : undefined,
      };
      setMessages((prev) => [...prev, reply]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now() + 1}`,
          role: 'assistant',
          content: 'Could not reach the project assistant server. Please check that the backend is running.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const quickPrompts = [
    { label: 'Which items have low stock?', icon: <AlertTriangle size={14} className="text-semantic-danger" /> },
    { label: 'Show pending purchase orders', icon: <CheckCircle2 size={14} className="text-semantic-success" /> },
    { label: 'Show high risk suppliers', icon: <TrendingUp size={14} className="text-accent-primary" /> },
    { label: 'Write a supplier price email', icon: <FileText size={14} className="text-amber-600" /> },
  ];

  return (
    <div className="h-[calc(100vh-116px)] flex flex-col space-y-[16px]">
      <PageHeader
        title="Project Assistant"
        description="Answers questions strictly from your live SmartProcure inventory, orders, and suppliers."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Project Assistant' }]}
        actions={
          <div className="flex items-center gap-[8px]">
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={() => setMessages(messages.slice(0, 1))}
            >
              New Chat
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 size={14} />}
              onClick={() => setMessages(messages.slice(0, 1))}
            >
              Clear
            </Button>
          </div>
        }
      />

      <div className="flex-1 bg-white border border-border-default rounded-[12px] flex flex-col overflow-hidden shadow-xs">
        <div className="px-[20px] py-[12px] border-b border-border-default bg-subtle/40 flex items-center justify-between">
          <div className="flex items-center gap-[8px]">
            <div className="w-[26px] h-[26px] rounded-[6px] bg-accent-primary text-white flex items-center justify-center">
              <Sparkles size={14} />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-text-primary">SmartProcure Project Assistant</div>
              <div className="text-[11px] text-text-tertiary">Scoped strictly to your live inventory &amp; order database</div>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-[20px] space-y-[18px]">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-[12px] max-w-[820px] ${msg.role === 'user' ? 'ml-auto flex-row-reverse' : ''}`}
            >
              {msg.role === 'assistant' ? (
                <div className="w-[32px] h-[32px] rounded-[8px] bg-accent-primary text-white flex items-center justify-center shrink-0">
                  <Sparkles size={15} />
                </div>
              ) : (
                <Avatar name={user?.full_name || 'User'} size="sm" />
              )}

              <div className={`space-y-[8px] ${msg.role === 'user' ? 'text-right' : 'flex-1'}`}>
                <div
                  className={`inline-block text-left px-[14px] py-[10px] rounded-[12px] text-[13px] leading-[20px] whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-accent-primary text-white'
                      : 'bg-subtle border border-border-default text-text-primary'
                  }`}
                >
                  {msg.content}
                </div>

                {msg.tableData && (
                  <div className="border border-border-default rounded-[8px] overflow-x-auto bg-white">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-subtle border-b border-border-default text-text-secondary">
                        <tr>
                          {msg.tableData.headers.map((h) => (
                            <th key={h} className="p-[8px] px-[12px] font-semibold">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-default">
                        {msg.tableData.rows.map((row, idx) => (
                          <tr key={idx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="p-[8px] px-[12px] text-text-primary">{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {msg.actionButtons && (
                  <div className="flex flex-wrap gap-[8px]">
                    {msg.actionButtons.map((btn, bIdx) => (
                      <Button
                        key={bIdx}
                        variant="secondary"
                        size="sm"
                        onClick={() => btn.path && navigate(btn.path)}
                      >
                        {btn.label} <ArrowRight size={12} />
                      </Button>
                    ))}
                  </div>
                )}

                <div className="text-[11px] text-text-tertiary">{msg.timestamp}</div>
              </div>
            </div>
          ))}

          {isTyping && (
            <div className="flex gap-[12px] items-center text-[12px] text-text-tertiary">
              <div className="w-[32px] h-[32px] rounded-[8px] bg-accent-primary text-white flex items-center justify-center">
                <Sparkles size={15} />
              </div>
              <span>Checking project database...</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="p-[14px] border-t border-border-default bg-subtle/30 space-y-[10px]">
          <div className="flex flex-wrap gap-[6px]">
            {quickPrompts.map((qp) => (
              <button
                key={qp.label}
                type="button"
                onClick={() => handleSendMessage(qp.label)}
                className="flex items-center gap-[6px] px-[10px] py-[5px] rounded-full bg-white border border-border-default hover:border-accent-primary text-[12px] text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                {qp.icon}
                <span>{qp.label}</span>
              </button>
            ))}
          </div>

          <div className="flex gap-[8px]">
            <textarea
              rows={1}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about stock, orders, suppliers, or prices..."
              className="flex-1 resize-none rounded-[8px] border border-border-default bg-white px-[12px] py-[9px] text-[13px] focus:outline-none focus:border-accent-primary"
            />
            <Button
              variant="primary"
              size="md"
              icon={<Send size={14} />}
              disabled={!inputValue.trim() || isTyping}
              onClick={() => handleSendMessage()}
            >
              Send
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
