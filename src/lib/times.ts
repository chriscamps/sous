/** Older recipes have the middle of a range as their timer, such as 17 min 30 sec for 15-20 min. */
export const tidyTimer = (secs: number) => (secs >= 600 && secs % 60 ? Math.floor(secs / 300) * 300 : secs);

/** Whether an instruction already says how long: "for 10 minutes", "an hour". */
export const statesTime = (text: string) => /(?:\b|\d)(?:min(?:ute)?s?|hours?|hrs?)\b|\d\s*sec(?:ond)?s?\b/i.test(text);
