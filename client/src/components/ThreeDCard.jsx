import { useRef } from "react";

/**
 * Wraps any content in a card that subtly tilts in 3D space toward the
 * mouse cursor - the "3D" visual signature used across the whole app.
 * Pure CSS transform, no extra dependency.
 */
export default function ThreeDCard({ children, className = "", intensity = 10, flat = false }) {
  const ref = useRef(null);

  function handleMouseMove(e) {
    const el = ref.current;
    if (!el || flat) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rotateY = ((x - rect.width / 2) / rect.width) * intensity;
    const rotateX = -((y - rect.height / 2) / rect.height) * intensity;
    el.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(0)`;
  }

  function handleMouseLeave() {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "rotateX(0deg) rotateY(0deg) translateZ(0)";
  }

  return (
    <div className="tilt-wrap">
      <div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={`glass-card transition-transform duration-200 ease-out will-change-transform ${className}`}
        style={{ transformStyle: "preserve-3d" }}
      >
        {children}
      </div>
    </div>
  );
}
