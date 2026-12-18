let androidPort: MessagePort | undefined;
let browserFrame: HTMLIFrameElement | undefined;

window.addEventListener("message", (event) => {
  if (event.source !== null || event.data !== "ecmms-print" || event.ports.length !== 1) return;
  androidPort?.close();
  androidPort = event.ports[0];
});

const printStyles = `
  @page { margin: 12mm; }
  :root { color-scheme: light; print-color-adjust: exact; }
  body { margin: 0; background: white; color: #0f172a; }
  h1 { margin: 0 0 4mm; font-size: 17pt; }
  .print-scope { container-type: inline-size; }
  .print-scope .overflow-x-auto { overflow: visible; }
  .print-scope tr, .print-scope img, .print-scope .qr-label { break-inside: avoid; }
  .print-scope .qr-label { width: min(65mm, 100%); margin-inline: auto; text-align: center; }
  .print-scope .qr-label img { width: 34mm; height: 34mm; border: 0; border-radius: 0; }
`;

function makePrintDocument(title: string, content: HTMLElement, subtitle?: string) {
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = "en";
  doc.documentElement.dataset.theme = "light";
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  doc.head.prepend(policy);
  const style = doc.createElement("style");
  const sheets = Array.from(document.styleSheets).flatMap((sheet) => {
    try {
      return Array.from(sheet.cssRules, (rule) => rule.cssText);
    } catch {
      return [];
    }
  });
  style.textContent = [...sheets, printStyles].join("\n");
  doc.head.append(style);
  doc.body.className = "print-scope";
  if (subtitle) {
    const heading = doc.createElement("h1");
    heading.textContent = title;
    const detail = doc.createElement("p");
    detail.className = "mb-4 text-sm text-slate-600";
    detail.textContent = subtitle;
    doc.body.append(heading, detail);
  }
  doc.body.append(doc.importNode(content, true));
  doc.body.querySelectorAll(".no-print").forEach((element) => element.remove());
  return "<!doctype html>" + doc.documentElement.outerHTML;
}

export async function printDocument(title: string, content: HTMLElement, subtitle?: string) {
  if (!androidPort && navigator.userAgent.includes("ECMMSNativeReports")) {
    const message = navigator.userAgent.includes("ECMMSNativePrint")
      ? "Printing is still connecting. Try again."
      : "Update ECMMS Mobile to print here, or use Print in your browser.";
    throw new Error(message);
  }
  const html = makePrintDocument(title, content, subtitle);
  const port = androidPort;
  if (port) {
    const reply = new MessageChannel();
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Printing timed out. Try again.")), 16000);
        reply.port1.onmessage = ({ data }) => {
          window.clearTimeout(timer);
          if (data === "opened") resolve();
          else reject(new Error("Couldn’t open Android printing. Try again."));
        };
        try {
          port.postMessage(JSON.stringify({ title, html }), [reply.port2]);
        } catch (error) {
          window.clearTimeout(timer);
          reply.port2.close();
          reject(error);
        }
      });
    } finally {
      reply.port1.close();
    }
    return;
  }

  browserFrame?.remove();
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;width:800px;height:1100px;border:0";
  frame.srcdoc = html;
  browserFrame = frame;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Printing timed out. Try again.")), 10000);
      frame.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      document.body.append(frame);
    });
    const printWindow = frame.contentWindow;
    if (!printWindow) throw new Error("Couldn’t open the print dialog. Try again.");
    printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
