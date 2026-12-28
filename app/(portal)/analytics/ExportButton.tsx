"use client";

export default function ExportButton() {
  function run() {
    const before = document.title;
    const d = new Date().toISOString().slice(0, 10);
    document.title = `Offradius Analytics ${d}`;
    const restore = () => {
      document.title = before;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    // Hold off the background refresh before the print dialog opens.
    window.dispatchEvent(new Event("beforeprint"));
    window.print();
  }
  return (
    <button type="button" className="an-export" onClick={run}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10M8 10.5l4 4 4-4M5 19h14" /></svg>
      Export PDF
    </button>
  );
}
