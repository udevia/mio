import React, { useState, useEffect, useRef } from "react";
import { useConfig } from "payload/components/utilities";
import { useAuth } from "payload/components/utilities";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatAgentProps {
  onClose?: () => void;
}

const ChatAgent: React.FC<ChatAgentProps> = ({ onClose }) => {
  const config = useConfig();
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll al final de los mensajes
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async () => {
    if (!inputMessage.trim() || loading) return;

    const userMessage = inputMessage.trim();
    setInputMessage("");
    setLoading(true);

    // Agregar mensaje del usuario
    const newUserMessage: ChatMessage = {
      role: "user",
      content: userMessage,
    };
    setMessages((prev) => [...prev, newUserMessage]);

    try {
      // Payload CMS usa cookies HTTP-only para autenticación
      // No necesitamos obtener el token manualmente, las cookies se envían automáticamente
      // con credentials: "include"
      
      // Realizar petición al endpoint de chat
      const response = await fetch(`${config.serverURL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include", // Incluir cookies automáticamente (Payload usa cookies HTTP-only)
        body: JSON.stringify({
          message: userMessage,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Error al procesar el mensaje");
      }

      // Agregar respuesta del asistente
      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: data.response || "No se recibió respuesta",
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error: any) {
      const errorMessage: ChatMessage = {
        role: "assistant",
        content: `Error: ${error.message || "Error desconocido"}`,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setLoading(false);
    }
  };

  const resetChat = async () => {
    try {
      // Payload CMS usa cookies HTTP-only, se envían automáticamente con credentials: "include"
      await fetch(`${config.serverURL}/api/chat/reset`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include", // Incluir cookies automáticamente
      });

      setMessages([]);
    } catch (error) {
      console.error("Error al reiniciar chat:", error);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div
      ref={chatContainerRef}
      style={{
        position: "fixed",
        bottom: isMinimized ? "20px" : "20px",
        right: "20px",
        width: isMinimized ? "350px" : "450px",
        height: isMinimized ? "60px" : "600px",
        backgroundColor: "white",
        borderRadius: "12px",
        boxShadow: "0 4px 20px rgba(0,0,0,0.15)",
        display: "flex",
        flexDirection: "column",
        zIndex: 9999,
        transition: "all 0.3s ease",
        border: "1px solid #e0e0e0",
      }}
    >
      {/* Header */}
      <div
        style={{
          background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          color: "white",
          padding: "1rem",
          borderRadius: "12px 12px 0 0",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: "pointer",
        }}
        onClick={() => setIsMinimized(!isMinimized)}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span style={{ fontSize: "1.2rem" }}>🤖</span>
          <div>
            <div style={{ fontWeight: "bold", fontSize: "1rem" }}>Asistente IA</div>
            <div style={{ fontSize: "0.75rem", opacity: 0.9 }}>
              {isMinimized ? "Haz clic para expandir" : "Análisis de datos del negocio"}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          {!isMinimized && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                resetChat();
              }}
              style={{
                background: "rgba(255,255,255,0.2)",
                border: "none",
                color: "white",
                padding: "0.25rem 0.5rem",
                borderRadius: "4px",
                cursor: "pointer",
                fontSize: "0.75rem",
              }}
              title="Reiniciar conversación"
            >
              🔄
            </button>
          )}
          {onClose && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              style={{
                background: "rgba(255,255,255,0.2)",
                border: "none",
                color: "white",
                padding: "0.25rem 0.5rem",
                borderRadius: "4px",
                cursor: "pointer",
                fontSize: "0.75rem",
              }}
              title="Cerrar"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {!isMinimized && (
        <>
          {/* Messages */}
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "1rem",
              backgroundColor: "#f8f9fa",
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  textAlign: "center",
                  color: "#666",
                  padding: "2rem",
                  fontSize: "0.9rem",
                }}
              >
                <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>💬</div>
                <div style={{ fontWeight: "bold", marginBottom: "0.5rem" }}>
                  Asistente de Análisis de Datos
                </div>
                <div>
                  Haz preguntas sobre tu negocio, por ejemplo:
                  <ul style={{ textAlign: "left", marginTop: "0.5rem", paddingLeft: "1.5rem" }}>
                    <li>"¿Cuántas órdenes hay pendientes?"</li>
                    <li>"Dame un resumen del negocio"</li>
                    <li>"¿Cuáles son los productos más vendidos?"</li>
                    <li>"¿Cuál es el valor del inventario?"</li>
                  </ul>
                </div>
              </div>
            ) : (
              messages.map((msg, index) => (
                <div
                  key={index}
                  style={{
                    marginBottom: "1rem",
                    display: "flex",
                    justifyContent: msg.role === "user" ? "flex-end" : "flex-start",
                  }}
                >
                  <div
                    style={{
                      maxWidth: "80%",
                      padding: "0.75rem 1rem",
                      borderRadius: "12px",
                      backgroundColor: msg.role === "user" ? "#667eea" : "white",
                      color: msg.role === "user" ? "white" : "#333",
                      boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {msg.content}
                  </div>
                </div>
              ))
            )}
            {loading && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-start",
                  marginBottom: "1rem",
                }}
              >
                <div
                  style={{
                    padding: "0.75rem 1rem",
                    borderRadius: "12px",
                    backgroundColor: "white",
                    color: "#666",
                    boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
                  }}
                >
                  <span style={{ display: "inline-block", animation: "pulse 1.5s infinite" }}>
                    Pensando...
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div
            style={{
              padding: "1rem",
              borderTop: "1px solid #e0e0e0",
              backgroundColor: "white",
              borderRadius: "0 0 12px 12px",
            }}
          >
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <textarea
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyPress={handleKeyPress}
                placeholder="Escribe tu pregunta aquí... (Enter para enviar, Shift+Enter para nueva línea)"
                style={{
                  flex: 1,
                  padding: "0.75rem",
                  border: "1px solid #ddd",
                  borderRadius: "8px",
                  resize: "none",
                  fontFamily: "inherit",
                  fontSize: "0.9rem",
                  minHeight: "60px",
                  maxHeight: "120px",
                }}
                rows={2}
                disabled={loading}
              />
              <button
                onClick={sendMessage}
                disabled={loading || !inputMessage.trim()}
                style={{
                  padding: "0.75rem 1.5rem",
                  background: loading || !inputMessage.trim() ? "#ccc" : "#667eea",
                  color: "white",
                  border: "none",
                  borderRadius: "8px",
                  cursor: loading || !inputMessage.trim() ? "not-allowed" : "pointer",
                  fontWeight: "bold",
                  fontSize: "0.9rem",
                  alignSelf: "flex-end",
                }}
              >
                {loading ? "..." : "Enviar"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ChatAgent;

