// Zentrale Konfiguration für Barservice
export const SUPABASE_URL = "https://zevrwhpkwyhfxcswkrul.supabase.co";
export const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpldnJ3aHBrd3loZnhjc3drcnVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU5MTY2ODAsImV4cCI6MjEwMTQ5MjY4MH0.HljJVYbSwemdR7L7PEuh_rN2PhnHl7Nfh-D8QiADYOo";

export const STORAGE_KEYS = {
  authSession: "barservice.authSession",
  eventId: "barservice.eventId",
  eventRole: "barservice.eventRole",
  tvSession: "barservice.tvSession",
};

export const ROLE_LABELS = {
  admin: "Admin",
  drinks_editor: "Getränke-Admin",
  user: "User",
};

export const EVENT_ROLE_LABELS = {
  kellner: "Kellner",
  barkeeper: "Bar-Keeper",
};

export const STATUS_LABELS = {
  offen: "Offen",
  in_zubereitung: "In Zubereitung",
  fertig: "Fertig",
  serviert: "Ausgeliefert",
};

export const BOARD_STATUSES = ["offen", "in_zubereitung", "fertig"];

const BARKEEPER_TRANSITIONS = {
  offen: "in_zubereitung",
  in_zubereitung: "fertig",
};

const WAITER_TRANSITIONS = {
  fertig: "serviert",
};

export function getNextStatus(currentStatus, role) {
  if (role === "admin") {
    return BARKEEPER_TRANSITIONS[currentStatus] ?? WAITER_TRANSITIONS[currentStatus] ?? null;
  }
  if (role === "barkeeper") return BARKEEPER_TRANSITIONS[currentStatus] ?? null;
  if (role === "kellner") return WAITER_TRANSITIONS[currentStatus] ?? null;
  return null;
}
