/**
 * The app's card: a soft glass panel with a shadow. It stays still. (It used
 * to tilt toward the mouse, which made pages move whenever the cursor did.)
 * `intensity` and `flat` are still accepted so existing pages keep working.
 */
export default function ThreeDCard({ children, className = "" }) {
  return (
    <div>
      <div className={`glass-card ${className}`}>{children}</div>
    </div>
  );
}
