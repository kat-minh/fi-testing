type MessageRequest = {
  id: string;
  type: string;
  payload: any;
};

type MessageResponse = {
  id: string;
  status: "success" | "error";
  data: any;
  error?: string;
};

class MessagingLayer {
  private iframe: HTMLIFrameElement | null = null;
  private pendingRequests = new Map<
    string,
    {
      resolve: (data: any) => void;
      reject: (error: any) => void;
      timeout: number | undefined;
    }
  >();

  constructor() {
    window.addEventListener("message", this.handleResponse.bind(this));
  }

  setIframe(iframe: HTMLIFrameElement) {
    this.iframe = iframe;
    console.log(`[Messaging] Vault iframe set: ${iframe.src}`);
  }

  private handleResponse(event: MessageEvent) {
    // SECURITY: Validate message structure
    const response: MessageResponse = event.data;
    if (!response || typeof response !== "object" || !response.id) {
      console.warn(`[Messaging] Invalid message structure:`, response);
      return;
    }

    const pending = this.pendingRequests.get(response.id);
    if (!pending) {
      console.warn(`[Messaging] No pending request for ID: ${response.id}`);
      return;
    }

    if (pending.timeout) clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.id);

    if (response.status === "success") {
      console.log(`[Messaging] Response received for ${response.id}: success`);
      pending.resolve(response.data);
    } else {
      console.error(
        `[Messaging] Response received for ${response.id}: error - ${response.error}`,
      );
      pending.reject(new Error(response.error || "Vault Request Failed"));
    }
  }

  send(type: string, payload: any, timeoutMs = 5000): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.iframe || !this.iframe.contentWindow) {
        return reject(new Error("Vault Connection Lost"));
      }

      const id = crypto.randomUUID();
      const request: MessageRequest = { id, type, payload };

      const timeout =
        timeoutMs > 0
          ? window.setTimeout(() => {
              if (this.pendingRequests.has(id)) {
                this.pendingRequests.delete(id);
                reject(
                  new Error(`Vault Timeout: ${type} exceeded ${timeoutMs}ms`),
                );
              }
            }, timeoutMs)
          : undefined;

      this.pendingRequests.set(id, { resolve, reject, timeout });

      // SECURITY: Use "*" for same-origin iframe (origin validation on vault side)
      this.iframe.contentWindow.postMessage(request, "*");
      console.log(`[Messaging] Sent ${type} request with ID: ${id}`, {
        payload,
        timeout: timeoutMs,
      });
    });
  }

  async handshake(): Promise<void> {
    try {
      const result = await this.send("PING", null);
      if (result !== "PONG") throw new Error("Contract Violation");
      console.log("Vault Handshake: SUCCESS");
    } catch (err) {
      console.error("Vault Handshake: FAILED", err);
      throw err;
    }
  }
}

export const messaging = new MessagingLayer();
