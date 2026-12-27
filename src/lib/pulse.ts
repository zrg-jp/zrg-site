/** 看板と全レールで一つ。連打を予約せず、その場で捨てる。 */
export function pulseGate() {
  let next = 0;
  return (now: number) => {
    if (now < next) return false;
    next = now + 500;
    return true;
  };
}
