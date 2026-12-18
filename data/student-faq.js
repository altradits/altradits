// Student answer bank for the tracker: every question a Builder Path
// student is likely to ask, answered plainly from the published rules.
// The Community Care team answers from this bank only, so students get
// help with no AI key anywhere in the loop. Owners are named team
// members (data/team-comms.js, growth department) whose stamp signs each
// answer. Unmatched questions are recorded for the weekly answer-bank
// review (lib/learning.js) instead of being guessed at.

export const STUDENT_FAQS = [
  {
    id: "start",
    owner: "Esther Omondi",
    question: "How do I start day 1?",
    answer: "Create a public GitHub repository named builder-log on your own account. Write days/2026-11-09.md with your first terminal steps (pwd, ls, cd, cat, grep) and what each one printed. Commit it the same day. That commit is day 1 proven.",
    links: [{ label: "The Builder Path", url: "/tracker" }],
  },
  {
    id: "prove",
    owner: "Esther Omondi",
    question: "How does a day get proven done?",
    answer: "Only by your public GitHub activity on that Nairobi date: a log file with a matching commit, a pull request review, an issue, a pull request, or a merge on a tracked project. Stronger evidence can satisfy a weaker day. Work done late never reopens a missed day.",
    links: [{ label: "How the tracker reads GitHub", url: "/tracker" }],
  },
  {
    id: "streak",
    owner: "Esther Omondi",
    question: "What is a streak and what breaks it?",
    answer: "Your streak is the run of consecutive days proven done. Sundays are rest days: they keep the streak alive without extending it. Today, while still open, never breaks it. Missing a normal day ends the run, and the next proven day starts a new one.",
    links: [{ label: "Your tracker", url: "/tracker" }],
  },
  {
    id: "missed",
    owner: "Ivy Mutua",
    question: "I missed a day. What happens now?",
    answer: "The day stays missed. Nothing is charged back and nothing is locked. Do tomorrow's task tomorrow: late work does not reopen a missed day, and a fresh proven day starts your streak again.",
    links: [{ label: "The Builder Path rules", url: "/tracker" }],
  },
  {
    id: "repos",
    owner: "David Wolde",
    question: "Which repositories count towards my days?",
    answer: "The tracked public projects listed on the tracker page (Bitcoin Core, LND and the other open-source projects there). Your own repositories never count as upstream work. Your builder-log repository counts only as log evidence for log days.",
    links: [{ label: "Tracked projects", url: "/tracker" }],
  },
  {
    id: "review",
    owner: "Esther Omondi",
    question: "How do pull request reviews count?",
    answer: "Reviewing someone else's pull request on a tracked project counts, including a review comment. Test the change before you trust it: run it, read the diff, and say what you saw. A review that only says looks good still counts as activity, but honest testing is the skill being built.",
    links: [{ label: "Review guide", url: "/lnd-review-guide" }],
  },
  {
    id: "payment",
    owner: "Ivy Mutua",
    question: "What do I pay, and when?",
    answer: "20 sats per day, paid by Lightning invoice to Altradits. Pay ahead with a package if you like: 7 days for 100 sats, or 30 days for 400 sats. Each new day needs a new invoice unless a package covers it. Your paid-until date is shown on your tracker.",
    links: [{ label: "Your student tracker", url: "/tracker" }],
  },
  {
    id: "expire",
    owner: "Ivy Mutua",
    question: "What happens when my paid days run out?",
    answer: "Your personal tracker and morning mails pause. You keep the free preview of each day's task, and you can renew any morning with a new invoice. Your calendar and streak history stay as they were.",
    links: [{ label: "Renew on the tracker", url: "/tracker" }],
  },
  {
    id: "reminders",
    owner: "Esther Omondi",
    question: "When do the reminder mails arrive?",
    answer: "One mail each morning, Nairobi time, on your paid days. It carries that day's task and whether the tracker already found your proof. On your last paid day it says tomorrow needs a new invoice.",
    links: [{ label: "Your student tracker", url: "/tracker" }],
  },
  {
    id: "username",
    owner: "Ivy Mutua",
    question: "I used the wrong GitHub username. How do I fix it?",
    answer: "Subscribe again with the same email and the correct username. Before payment it simply replaces the name. After payment, unsubscribe with the link in any mail, then subscribe fresh with the right name. Your new tracker reads the new account from then on.",
    links: [{ label: "Subscribe again", url: "/tracker" }],
  },
  {
    id: "private",
    owner: "Esther Omondi",
    question: "My builder-log repository is private and my days do not count. Why?",
    answer: "The tracker only reads public repositories, so nobody has to trust it with private work. Make builder-log public in its GitHub settings. Your log days start counting from public commits.",
    links: [{ label: "GitHub repo settings", url: "https://docs.github.com/en/repositories/creating-and-managing-repositories/setting-repository-visibility" }],
  },
  {
    id: "unsubscribe",
    owner: "Ivy Mutua",
    question: "How do I stop the mails?",
    answer: "Use the unsubscribe link at the foot of any reminder mail. Mails stop at once and your student access ends. You can subscribe again any time with the same email.",
    links: [{ label: "The tracker", url: "/tracker" }],
  },
  {
    id: "privacy",
    owner: "David Wolde",
    question: "What do you read on my GitHub account?",
    answer: "Only public activity: public events, public pull requests, reviews and your public builder-log. No token from you is asked for, and nothing private is read. The same computation runs for the public tracker you can see.",
    links: [{ label: "The public tracker", url: "/tracker" }],
  },
  {
    id: "stuck",
    owner: "Esther Omondi",
    question: "I am stuck on a terminal or git error. What do I do?",
    answer: "Write the exact command and the exact error into your log file for today, then ask us here with that text. Most stuck days are one wrong path or one missing step. If you are setting up Bitcoin Core or LND later, the guides below walk the same steps slowly.",
    links: [{ label: "Library", url: "/library" }, { label: "Bitcoin Core guide", url: "/bitcoin-core" }],
  },
  {
    id: "node",
    owner: "David Wolde",
    question: "Do I need my own Bitcoin node for the Builder Path?",
    answer: "No. The early path needs only Git, GitHub and a terminal. Node setup comes later in the guides, and running your own node is taught there step by step.",
    links: [{ label: "Bitcoin Core guide", url: "/bitcoin-core" }, { label: "Lightning guide", url: "/lightning" }],
  },
];
