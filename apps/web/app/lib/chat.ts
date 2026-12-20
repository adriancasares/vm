export const chatEndpoint = "/api/v1/chat";
export const chatDurations = [5, 15, 30, 60];
export const defaultChatMinutes = 15;

export type ChatSlot = { id: string; code: string; expires: number };

export type ChatTool = {
  name: string;
  title: string;
  description: string;
  method: string;
  path: string;
  tokenHeader: string;
  contentType: string;
  maxBytes: number;
};

export type ChatExchange = {
  entry: string;
  source: string;
  replyToken: string;
  expires: number;
  instructions: string;
  tools: ChatTool[];
};

export type ChatStatus = { redeemed: boolean; source: string | null; tools: ChatTool[] };
