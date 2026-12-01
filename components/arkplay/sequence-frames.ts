export const MAX_IN_FLIGHT = 4;

export function nearbyFrames(wanted: number, count: number, radius = 8): number[] {
  if (count <= 0) return [];
  const center = Math.min(count - 1, Math.max(0, wanted));
  const frames = [center];
  for (let distance = 1; distance <= radius; distance++) {
    if (center + distance < count) frames.push(center + distance);
    if (center - distance >= 0) frames.push(center - distance);
  }
  return frames;
}
