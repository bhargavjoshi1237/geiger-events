// Which of a ticket's refreshing codes to show now. `pack` is the answer of /api/portal/ticket/[id]/codes, with `ahead`, how far the server's clock is
// ahead of this device's. Pure.

export const withClock = (data, deviceNow) => ({ ...data, ahead: data.now - deviceNow });

// { code, left, secondsLeft }: the code for this moment or null once they ran out, how many are left, and when the next one is due.
export function codeNow(pack, deviceNow) {
  const now = deviceNow + pack.ahead;
  const index = Math.floor(now / pack.stepMs) - pack.first;
  return {
    code: pack.codes[index] || null,
    left: Math.max(0, pack.codes.length - index - 1),
    secondsLeft: Math.ceil((pack.stepMs - (now % pack.stepMs)) / 1000),
  };
}
