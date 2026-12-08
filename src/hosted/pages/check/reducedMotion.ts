/** Whether the person asked for less motion; read when a scene is drawn (the page mounts after the preference is known). */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
