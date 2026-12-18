let reportPort: MessagePort | undefined;

window.addEventListener("message", (event) => {
  if (event.source !== null || event.data !== "ecmms-report-download" || event.ports.length !== 1) return;
  reportPort?.close();
  reportPort = event.ports[0];
});

export function downloadAndroidReport(query: string, token: string, signal: AbortSignal) {
  const port = reportPort;
  if (!port) {
    if (navigator.userAgent.includes("ECMMSNativeReports")) {
      throw new Error("Report downloads are still connecting. Try again.");
    }
    return;
  }
  signal.throwIfAborted();
  const channel = new MessageChannel();

  return new Promise<"downloads" | "file" | "canceled">((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener("abort", cancel);
      channel.port1.close();
    };
    const cancel = () => {
      channel.port1.postMessage("cancel");
      cleanup();
      reject(signal.reason);
    };
    channel.port1.onmessage = ({ data }) => {
      cleanup();
      if (data === "downloads" || data === "file" || data === "canceled") {
        resolve(data);
      } else {
        reject(new Error(typeof data === "string" ? data : "Couldn’t save the report."));
      }
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      port.postMessage(JSON.stringify({ query, token }), [channel.port2]);
    } catch (error) {
      cleanup();
      channel.port2.close();
      reject(error);
    }
  });
}
