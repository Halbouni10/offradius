// Shown instantly while a portal page is loading, so switching tabs never looks frozen.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton skel-title" />
      <div className="skeleton skel-line" />
      <div className="skeleton skel-card" />
    </div>
  );
}
