// What a list of settings in words says differently from before.

// What a line is about, so a newer one about the same thing takes its place.
const subject = (line) => line.replace(/: .*$/, "").replace(/ hidden$/, "|shown").replace(/ shown$/, "|shown").replace(/ starts folded$/, "|starts open").replace(/ shows only on phones$/, "|shows on computers too");
// Orders are long, so those only say what they are now.
const withWas = (line, was) => (was?.includes(": ") && !was.startsWith("Order: ") ? `${line} (was ${was.slice(was.indexOf(": ") + 2)})` : line);

// `usual` is what a setting is called once it is gone again.
export function changedLines(old, now, usual) {
  const back = old.filter((line) => !now.some((other) => subject(other) === subject(line)));
  return [
    ...now.filter((line) => !old.includes(line)).map((line) => withWas(line, old.find((other) => subject(other) === subject(line)))),
    ...back.map((line) => (subject(line).includes("|") ? subject(line).replace("|", " ") : `${subject(line)}: ${usual}`)),
  ];
}
