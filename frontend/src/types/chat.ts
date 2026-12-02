export type Platform = "twitch" | "kick" | "youtube" | "local";

export type StreamStatus = {
  connected: boolean;
  status: "disconnected" | "connecting" | "connected" | "error";
  plataforma: Platform | null;
  identificador: string | null;
  url: string | null;
  error: string | null;
};

export type ChatHealth = {
  estado: "Normal" | "Sospechoso" | "Bajo Ataque" | string;
  tasa_bots: number;
  raid_activo: boolean;
  recomendacion: string;
};

export type TopUser = {
  id: number;
  username: string;
  plataforma: string;
  riesgo_acumulado: number;
  estado: "activo" | "silenciado" | "falso_positivo" | string;
  total_alertas: number;
};

export type Metrics = {
  total_procesados: number;
  trafico_seguro: number;
  spam_bloqueado: number;
  salud?: ChatHealth;
  top_reincidentes?: TopUser[];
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
  es_raid?: boolean;
  motivos: string[];
  estado_usuario: "activo" | "silenciado" | "falso_positivo" | string;
};

export type AlertRecord = {
  id: number;
  username: string;
  plataforma: string;
  nivel_riesgo: number;
  motivo: string;
  fecha_alerta: string;
  texto_evidencia: string;
  estado_usuario: string;
};

export type TextRule = {
  id: number;
  tipo: "blacklist" | "whitelist";
  patron: string;
  fecha_creacion: string;
};

export type TimelinePoint = {
  label: string;
  seguros: number;
  bots: number;
};
