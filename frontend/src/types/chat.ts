export type Platform = "twitch" | "kick" | "youtube" | "local";

export type StreamStatus = {
  connected: boolean;
  status: "disconnected" | "connecting" | "connected" | "error";
  plataforma: Platform | null;
  identificador: string | null;
  url: string | null;
  error: string | null;
};

export type Metrics = {
  total_procesados: number;
  trafico_seguro: number;
  spam_bloqueado: number;
};

export type ChatEvent = {
  id: string;
  alerta_id: number | null;
  username: string;
  texto: string;
  texto_normalizado?: string;
  timestamp: number;
  plataforma: Platform | string;
  riesgo: number;
  es_bot: boolean;
  motivos: string[];
  estado_usuario: "activo" | "silenciado" | "falso_positivo" | string;
};

export type TimelinePoint = {
  label: string;
  seguros: number;
  bots: number;
};
