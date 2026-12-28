export type WalkLeg = { index: number; points: number[][] }
export function track(points: number[][]) {
  const distance = [0]
  for (let i = 1; i < points.length; i++) {
    distance.push(
      distance[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    )
  }
  const length = distance.at(-1)!
  function at(d: number) {
    if (length === 0) return points[0]
    const step = distance.findIndex((v, i) => i > 0 && v >= d && v > distance[i - 1])
    if (step === -1) return points.at(-1)!
    const fraction = (d - distance[step - 1]) / (distance[step] - distance[step - 1])
    return points[step - 1].map((v, j) => v + fraction * (points[step][j] - v))
  }
  return { length, at }
}
