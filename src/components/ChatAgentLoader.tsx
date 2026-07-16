/**
 * Componente que carga el chat del agente IA en el admin de Payload
 * Este componente se monta automáticamente cuando se carga el admin
 */

import React, { useEffect, useState } from "react";
import ChatAgent from "./ChatAgent";

const ChatAgentLoader: React.FC = () => {
  const [showChat, setShowChat] = useState(false);

  useEffect(() => {
    // Verificar si el agente está disponible
    const checkAgentStatus = async () => {
      try {
        const response = await fetch("/api/chat/status");
        const data = await response.json();
        if (data.configured) {
          setShowChat(true);
        }
      } catch (error) {
        console.error("Error verificando estado del agente:", error);
      }
    };

    // Esperar un poco para que el admin esté completamente cargado
    const timer = setTimeout(checkAgentStatus, 2000);
    return () => clearTimeout(timer);
  }, []);

  if (!showChat) {
    return null;
  }

  return <ChatAgent />;
};

export default ChatAgentLoader;

