import { fail } from './accounts.js'
import { transaction } from './db.js'
import { recordReputation } from './policy.js'

export const automatedRepCap = 15
export const trainingPassRatio = 0.8

export const citizenRights = [
  {
    id: 'participate',
    name: 'Participate & Curate',
    description: 'Publish posts, reply to discussions, write and improve Wiki articles, build Notebooks, and play Trivia.',
  },
  {
    id: 'flag.harm',
    name: 'Harm & Abuse Flags',
    description: 'Report spam, harassment, hate/doxxing, impersonation, or illegal/NSFW abuse immediately with zero reputation required.',
  },
  {
    id: 'proposal.create',
    name: 'Submit Citizen Proposals',
    description: 'Propose new site rules, flag definitions, or policy changes. Proposal rights always belong to every citizen.',
  },
  {
    id: 'proposal.advance',
    name: 'Vote to Advance Proposals',
    description: 'Vote on which citizen proposals have enough community support to enter formal legislative deliberation.',
  },
  {
    id: 'legislation.deliberate',
    name: 'Legislative Deliberation',
    description: 'Join open public debate on any proposal that advances to deliberation.',
  },
]

export const flagClasses = [
  {
    id: 'harm',
    name: 'Harm & Abuse',
    tier: 0,
    minimumReputation: 0,
    penalty: 'Immediate triage (larger hit if upheld)',
    graceWindow: 'No 7-day wait',
    examples: 'Spam, harassment, doxxing, impersonation, illegal or unsafe content.',
    summary: 'Free and open to every citizen from day one. Routes straight to urgent review.',
  },
  {
    id: 'housekeeping',
    name: 'Housekeeping & Logistical',
    tier: 1,
    minimumReputation: 5,
    penalty: '0 rep (no penalty)',
    graceWindow: 'Helpful cleanup notice',
    examples: 'Missing commentary/context on a link or meme, wrong portal/category, broken media, unreadable formatting.',
    summary: 'Benefit of the doubt — no reputation is deducted. Gives the author or a helper a checklist to tidy things up.',
  },
  {
    id: 'accuracy',
    name: 'Knowledge & Accuracy',
    tier: 2,
    minimumReputation: 15,
    penalty: '-1 rep per unresolved flag',
    graceWindow: '7-day fix window',
    examples: 'Needs citation/source, factually inaccurate or outdated claim, unclear/unanswerable question, duplicate.',
    summary: 'Fix within 7 days for 0 rep lost. Timely fixes approved after day 7 automatically refund any rep deducted.',
  },
  {
    id: 'argument',
    name: 'Argument & Reasoning',
    tier: 4,
    minimumReputation: 50,
    penalty: '-1 to -2 rep per unresolved instance',
    graceWindow: '7-day fix window (quote-anchored)',
    examples: 'Ad hominem, straw man, false dilemma, circular reasoning, moving the goalposts, equivocation.',
    summary: 'Requires quoting the exact passage and explaining the flaw. Authors can rewrite the argument cleanly within 7 days to avoid losing rep.',
  },
]

export const privilegeTiers = [
  {
    tier: 1,
    id: 'quality-basics',
    name: 'Quality Steward',
    tagline: 'Award reputation & file penalty-free housekeeping flags',
    minimumReputation: 5,
    actions: ['contribution.evaluate', 'flag.housekeeping'],
    unlocks: [
      'Award Reputation (trophy button, up to 5/day) to genuinely helpful, well-crafted posts, replies, topics, and Wiki edits.',
      'Housekeeping Flags (0 rep penalty): flag missing commentary, broken links/media, formatting issues, or wrong portal/category.',
    ],
    briefing: [
      'Likes mean "I agree, enjoyed this, or appreciate it." Reputation Trophies mean "this adds lasting value — clear, thoughtful, well-explained, or genuinely useful."',
      'Never trade trophies with friends or award low-effort memes just because you agree with the sentiment.',
      'Housekeeping flags are constructive nudges, not punishments — they carry 0 rep penalty and help authors (or trusted editors) clean up logistical issues.',
      'For spam, harassment, or unsafe content, always use a Harm & Abuse flag instead of a Housekeeping flag.',
    ],
    abuseNote: 'Friend-farming trophies or spamming bogus flags can result in privilege restriction and mandatory re-training.',
    questions: [
      {
        id: 'qb-1',
        prompt: 'A member posts a funny one-line joke that makes you laugh, but adds no real insight to the discussion. What should you use?',
        options: [
          'Award a Reputation Trophy because you enjoyed it.',
          'Use a Like — save Reputation Trophies for contributions that add lasting quality or clarity.',
          'File a Harm & Abuse flag for being off-topic.',
        ],
        correct: 1,
        explanation: 'Likes express enjoyment or agreement; Reputation Trophies are reserved for clear, thoughtful, high-quality contributions.',
      },
      {
        id: 'qb-2',
        prompt: 'Someone drops a bare screenshot into a portal with no commentary or explanation, and it belongs in a different category. Which action fits best?',
        options: [
          'File a Housekeeping flag (missing commentary / wrong category) so they can tidy it up without losing rep.',
          'File a Harm & Abuse flag to get it removed immediately.',
          'Award a Reputation Trophy so more people see it.',
        ],
        correct: 0,
        explanation: 'Logistical issues like missing context or miscategorization belong in Housekeeping flags, which carry 0 rep penalty.',
      },
      {
        id: 'qb-3',
        prompt: 'You strongly disagree with a member’s well-sourced, calmly reasoned argument. Should you ever award it a Reputation Trophy?',
        options: [
          'Never — trophies are only for opinions you personally agree with.',
          'Yes — if the reasoning, clarity, and evidence elevate the discussion, it deserves reputation regardless of agreement.',
          'No — flag it as Housekeeping until they change their mind.',
        ],
        correct: 1,
        explanation: 'Reputation rewards craft, honesty, and clarity — not ideological agreement.',
      },
      {
        id: 'qb-4',
        prompt: 'A brand-new account posts commercial crypto spam links across three portals. Which flag should you use?',
        options: [
          'Housekeeping flag for broken formatting.',
          'Harm & Abuse flag (spam) so it enters immediate triage.',
          'Wait 7 days to see if they edit it.',
        ],
        correct: 1,
        explanation: 'Spam is a Harm & Abuse issue that should go straight to urgent review rather than a logistical housekeeping notice.',
      },
    ],
  },
  {
    tier: 2,
    id: 'accuracy-sources',
    name: 'Knowledge Verifier',
    tagline: 'Mark answers, link duplicates, and flag accuracy/citation issues',
    minimumReputation: 15,
    actions: ['answer.mark', 'question.duplicate', 'flag.accuracy'],
    unlocks: [
      'Mark Correct Answers on questions, awarding +1 rep to the answer author.',
      'Mark Duplicate Questions to consolidate overlapping threads (with author dispute support).',
      'Knowledge & Accuracy Flags (-1 rep after 7 days if unfixed): needs citation/source, factually inaccurate/outdated, or unclear question.',
      'Add a missing source to another member\'s Rabbit Hole fact for 0.020 IM (needs 15 rep).',
    ],
    briefing: [
      'Accuracy flags carry a real -1 rep consequence after 7 days if ignored — only file them when a concrete factual, citation, or clarity gap exists.',
      'Always state specifically what claim needs a source or why a figure/statement is outdated so the author can actually fix it.',
      'Mark an answer as Correct only when it directly and accurately resolves the question — not simply because it was first or popular.',
      'Mark a question as Duplicate only when the existing thread truly answers the same underlying question, not merely a loosely related topic.',
    ],
    abuseNote: 'Filing accuracy flags over subjective taste or opinion disputes counts as flag abuse if overturned.',
    questions: [
      {
        id: 'as-1',
        prompt: 'A member states as fact that a 2019 law banned a specific technology nationwide, with no source cited, and you know the law was repealed in 2023. What fits best?',
        options: [
          'File a Knowledge & Accuracy flag noting the claim is outdated/unsourced so they have 7 days to verify and update it.',
          'File a Harm & Abuse flag for misinformation.',
          'Leave a Housekeeping flag for formatting.',
        ],
        correct: 0,
        explanation: 'Factual/outdated claims without citations belong under Knowledge & Accuracy flags so the author can correct them within the 7-day fix window.',
      },
      {
        id: 'as-2',
        prompt: 'Someone writes "I think Dune Messiah is better than the first book." Should you flag it for "Needs citation"?',
        options: [
          'Yes — every claim on Iveki needs a footnote.',
          'No — personal aesthetic opinions do not require citations; accuracy flags are for verifiable factual claims.',
          'Yes — unless they quote three film critics.',
        ],
        correct: 1,
        explanation: 'Citation flags apply to empirical or historical claims presented as fact, never to subjective preferences.',
      },
      {
        id: 'as-3',
        prompt: 'Two questions mention Python lists, but one asks about sorting custom objects and the other asks about memory usage of tuples vs lists. Should you mark one as a duplicate?',
        options: [
          'Yes — they are both about Python lists.',
          'No — they ask fundamentally different questions whose answers do not solve each other.',
          'Yes — close the newer one automatically.',
        ],
        correct: 1,
        explanation: 'Duplicates must share the same core problem so an answer to one genuinely resolves the other.',
      },
      {
        id: 'as-4',
        prompt: 'An author fixes an accuracy flag on day 6, and a reviewer approves the edit on day 9. What happens to the author’s reputation?',
        options: [
          'They permanently lose -1 rep because approval happened after day 7.',
          'They lose 0 rep — timely fixes submitted before day 7 are protected, and any automatic deduction is refunded upon approval.',
          'They lose -2 rep for editing late.',
        ],
        correct: 1,
        explanation: 'The 7-day window rewards timely repair based on when the fix was submitted, never punishing authors for reviewer queue delays.',
      },
    ],
  },
  {
    tier: 3,
    id: 'curation-standards',
    name: 'Site-Wide Wiki & Portal Curator',
    tagline: 'Curate the Global Wiki and safeguard neutral organization across Community Portals',
    minimumReputation: 35,
    actions: ['wiki.subject.curate'],
    unlocks: [
      'Site-wide Global Wiki curation: unify canonical Wiki Subjects, add aliases, and organize cross-portal taxonomy.',
      'Community Portal safeguard: step into any Community Portal to fix taxonomy sabotage or restore neutrally categorized content (Personal Portals remain under their creator’s control).',
      'Writing, forking, and sharing Wiki articles remain open to every member at 0 rep; portal creators always manage their own portal’s local categories.',
    ],
    briefing: [
      'Curation keeps knowledge discoverable without erasing competing viewpoints — organize neutrally rather than renaming subjects to push a bias.',
      'Prefer merging genuinely redundant subjects over fracturing a topic into near-identical duplicates.',
      'Every curation change is logged and reversible; leave clear summaries when reorganizing shared structure.',
    ],
    abuseNote: 'Ideological renaming, vandalizing taxonomy, or deleting valid links will result in curation privilege restriction.',
    questions: [
      {
        id: 'cs-1',
        prompt: 'Two Wiki articles cover the exact same historical cipher under slightly different spellings. What is the best curation step?',
        options: [
          'Create a third subject to avoid choosing.',
          'Link both under a single canonical subject and keep clear aliases so readers find both cleanly.',
          'Delete one article without checking its content.',
        ],
        correct: 1,
        explanation: 'Canonical subjects with aliases preserve all perspectives while keeping discovery unified.',
      },
      {
        id: 'cs-2',
        prompt: 'You disagree with an author’s perspective in a well-written Wiki article. How should you use your curation privilege?',
        options: [
          'Move it into an obscure unrelated category so fewer people see it.',
          'Keep it accurately categorized where readers expect it, and address any real factual flaws through proper edits, forks, or discussion.',
          'Rename the subject title to mock the author’s position.',
        ],
        correct: 1,
        explanation: 'Taxonomy and curation must remain neutral; disagreement belongs in discussion, citations, or alternative forks.',
      },
      {
        id: 'cs-3',
        prompt: 'When creating a new Wiki subject or category, what makes it durable?',
        options: [
          'Clear, widely recognized naming that can hold multiple articles or perspectives over time.',
          'Hyper-specific phrasing tied to a single meme or temporary news cycle.',
          'Duplicating an existing subject with a slight capitalization tweak.',
        ],
        correct: 0,
        explanation: 'Durable, neutral subject names prevent taxonomy sprawl and make cross-portal linking work cleanly.',
      },
      {
        id: 'cs-4',
        prompt: 'Why should curators leave clear reasons when reorganizing shared subjects or categories?',
        options: [
          'It is only required for site admins.',
          'Transparency lets other curators and authors understand the rationale and catch mistakes quickly.',
          'It prevents anyone else from ever editing the subject again.',
        ],
        correct: 1,
        explanation: 'Shared curation relies on auditable, reversible decisions that peers can inspect and improve.',
      },
    ],
  },
  {
    tier: 4,
    id: 'logic-fallacies',
    name: 'Argument & Logic Critic',
    tagline: 'File quote-anchored Argument & Reasoning fallacy flags',
    minimumReputation: 50,
    actions: ['flag.argument'],
    unlocks: [
      'Argument & Reasoning Flags (quote-anchored, -1 to -2 rep after 7 days if unfixed): ad hominem, straw man, false dilemma, circular reasoning, moving the goalposts, equivocation, and more.',
      'Flag multiple genuinely distinct logical flaws within the same piece of content by quoting each passage.',
    ],
    briefing: [
      'Argument flags have the highest reputation impact — precision matters more here than anywhere else.',
      'An insult alone is rude, NOT an ad hominem fallacy. An ad hominem specifically attacks the person’s character/motive *as the reason their argument is false*.',
      'A straw man distorts or exaggerates an opponent’s actual position so it is easier to knock down; merely summarizing briefly without distorting the core claim is not a straw man.',
      'Always quote the exact offending sentence and explain the structural flaw cleanly so the author can rewrite their argument within 7 days.',
    ],
    abuseNote: 'Weaponizing fallacy labels against blunt but valid arguments is a fast path to overturned disputes and losing this privilege.',
    questions: [
      {
        id: 'lf-1',
        prompt: 'Compare: (A) "Your math on step 3 drops a negative sign, and honestly you’re being sloppy." vs. (B) "You dropped out of college, so your math on step 3 can’t be trusted." Which is an ad hominem fallacy?',
        options: [
          'Only (A), because it is rude.',
          'Only (B), because it uses a personal trait to dismiss the truth of the argument instead of addressing the math.',
          'Both (A) and (B) equally.',
        ],
        correct: 1,
        explanation: '(A) is blunt/rude but addresses step 3 directly; (B) commits an ad hominem by substituting personal background for refutation.',
      },
      {
        id: 'lf-2',
        prompt: 'User A: "We should add a 7-day grace window before deducting rep on quality flags." User B: "So you want zero moderation and total chaos where spammers run wild!" What fallacy is User B committing?',
        options: [
          'Circular reasoning.',
          'Straw man — distorting a narrow proposal into an extreme position User A never argued.',
          'Equivocation.',
        ],
        correct: 1,
        explanation: 'User B replaced a specific grace-window proposal with an extreme caricature ("zero moderation and total chaos").',
      },
      {
        id: 'lf-3',
        prompt: 'A post argues: "Either we ban all external links on Iveki or the site will be destroyed by scams — there is no middle ground." Which fallacy fits best?',
        options: [
          'False dilemma (false dichotomy) — presenting only two extreme options when workable middle paths exist.',
          'Ad hominem.',
          'Appeal to novelty.',
        ],
        correct: 0,
        explanation: 'It artificially collapses a spectrum of policy options (rate limits, reputation gates, link previews) into two extremes.',
      },
      {
        id: 'lf-4',
        prompt: 'A post states: "This policy is obviously fair because every rule in it treats people fairly." What logical flaw is present?',
        options: [
          'Moving the goalposts.',
          'Circular reasoning (begging the question) — assuming the conclusion as its own premise.',
          'False equivalence.',
        ],
        correct: 1,
        explanation: 'The claim restates "it is fair" as proof that "it is fair" without offering independent justification.',
      },
      {
        id: 'lf-5',
        prompt: 'What must you include when filing an Argument & Reasoning flag?',
        options: [
          'Just the fallacy name so the author can guess which paragraph you meant.',
          'The exact quoted passage and a concise explanation of the logical flaw so the author knows what to rewrite.',
          'A demand that the author be banned immediately.',
        ],
        correct: 1,
        explanation: 'Quote-anchored explanations make flags fair, repairable within 7 days, and objectively reviewable.',
      },
    ],
  },
  {
    tier: 5,
    id: 'moderation-review',
    name: 'Flag Moderator',
    tagline: 'Review submitted flag fixes and triage Harm & Abuse reports',
    minimumReputation: 85,
    actions: ['flag.review'],
    unlocks: [
      'Access the Flag Review Queue to approve or reject fixes submitted by authors and designated editors.',
      'Trigger automatic rep refunds when timely fixes (submitted before day 7) are approved.',
      'Triage urgent Harm & Abuse flags across the site.',
    ],
    briefing: [
      'Your job as a fix reviewer is to judge whether the flagged issue was genuinely addressed — never whether you agree with the post’s ideology.',
      'Approve a fix when the author (or a designated helper) meaningfully resolves the flagged defect, even if the post could still be improved in unrelated ways.',
      'Reject token/cosmetic edits (e.g., adding a single space to dodge a citation or fallacy flag) and explain concisely what still needs fixing.',
      'Never review flags on your own content or flags you personally filed.',
    ],
    abuseNote: 'Biased approvals/rejections overturned by Adjudicators generate moderator strikes and revoke review privileges.',
    questions: [
      {
        id: 'mr-1',
        prompt: 'A post was flagged for an ad hominem sentence. The author rewrote the paragraph to remove the personal attack and state their critique plainly, though you still disagree with their conclusion. What should you do?',
        options: [
          'Reject the fix because their conclusion is still wrong.',
          'Approve the fix — the flagged logical flaw was genuinely removed.',
          'Leave it unreviewed until day 7 expires so they lose rep anyway.',
        ],
        correct: 1,
        explanation: 'Reviewers evaluate whether the specific flagged problem was resolved, not whether they endorse the viewpoint.',
      },
      {
        id: 'mr-2',
        prompt: 'A post flagged for "Needs citation" is edited only to add a period at the end of the sentence, then submitted as fixed. What should you do?',
        options: [
          'Approve it because they edited the post.',
          'Reject the fix with a brief note explaining no source was actually added, reopening the flag.',
          'Delete the entire account.',
        ],
        correct: 1,
        explanation: 'Cosmetic edits do not resolve a substantive flag; rejecting reopens the flag with clear feedback.',
      },
      {
        id: 'mr-3',
        prompt: 'A friend designated by an away author edits the author’s post on day 4 to add the missing commentary and submits the fix. Is this valid?',
        options: [
          'No — only the original author can ever fix a flag.',
          'Yes — delegated editors fixing a flag in good faith fulfills the goal of improving site content.',
          'Only if the friend pays 5 rep.',
        ],
        correct: 1,
        explanation: 'Moderation exists to improve content; authorized helpers can repair flags cleanly when an author is away.',
      },
      {
        id: 'mr-4',
        prompt: 'Can you review a fix on a flag that you personally filed?',
        options: [
          'Yes — you know best what you meant.',
          'No — an uninvolved reviewer must evaluate fixes to keep the process impartial.',
          'Yes, as long as it has been 24 hours.',
        ],
        correct: 1,
        explanation: 'Separation between flagger and reviewer prevents personal grudges from controlling outcomes.',
      },
    ],
  },
  {
    tier: 6,
    id: 'jury-duty',
    name: 'Dispute Juror',
    tagline: 'Eligible for blind jury selection on contested flags and strikes',
    minimumReputation: 140,
    actions: ['dispute.jury'],
    unlocks: [
      'Enter the blind Jury Pool for disputed flags, duplicate disputes, and contested moderation calls.',
      'Vote to Uphold or Overturn based solely on the evidence, quoted text, and site rules.',
    ],
    briefing: [
      'Jurors are selected from uninvolved members — recuse yourself immediately if you have a personal conflict or prior argument with either party.',
      'Judge the exact quoted text and written rule, not the user’s past reputation or popularity.',
      'Distinguish an honest disagreement from a frivolous bad-faith dispute before recommending a strike.',
    ],
    abuseNote: 'Rubber-stamping votes or failing to recuse on conflicts removes you from the jury pool.',
    questions: [
      {
        id: 'jd-1',
        prompt: 'You are randomly selected for a dispute jury, and you recognize that you had a heated argument with the flagger yesterday. What must you do?',
        options: [
          'Vote against the flagger to teach them a lesson.',
          'Recuse yourself so an impartial juror takes the seat.',
          'Vote randomly to stay neutral.',
        ],
        correct: 1,
        explanation: 'Impartial juries depend on immediate recusal whenever a personal conflict exists.',
      },
      {
        id: 'jd-2',
        prompt: 'A low-rep user disputes a Straw Man flag filed by a 500-rep veteran. Reading the exact quote, the veteran clearly misread the post. How should you vote?',
        options: [
          'Side with the 500-rep veteran because they have more experience.',
          'Uphold the dispute and dismiss the flag based on the actual quoted text.',
          'Split the difference and deduct rep from both.',
        ],
        correct: 1,
        explanation: 'Evidence and the written standard always outweigh status or reputation score.',
      },
      {
        id: 'jd-3',
        prompt: 'When should a dispute be marked frivolous rather than simply overturned?',
        options: [
          'Every time the disputing author loses.',
          'Only when the dispute shows bad faith — e.g. zero engagement with the flag, abusive ranting, or blatant spam of the dispute button.',
          'Whenever the author has under 20 rep.',
        ],
        correct: 1,
        explanation: 'Good-faith disputes that fail simply result in the normal flag outcome; frivolous penalties deter deliberate abuse.',
      },
      {
        id: 'jd-4',
        prompt: 'What is the primary record you should base your jury vote on?',
        options: [
          'Who has more Likes on their post.',
          'The specific content snapshot, the quoted passage, the rule cited, and both parties’ written statements.',
          'Rumors in another portal.',
        ],
        correct: 1,
        explanation: 'Decisions must be grounded strictly in the case record and written standards.',
      },
    ],
  },
  {
    tier: 7,
    id: 'judicial-procedure',
    name: 'Dispute Judge',
    tagline: 'Preside over disputes, enforce rulings, and issue abuse strikes',
    minimumReputation: 225,
    actions: ['dispute.judge'],
    unlocks: [
      'Preside over formal dispute proceedings and keep arguments focused on the relevant standard.',
      'Enforce jury verdicts, record bad-flagger or frivolous-dispute strikes, and issue temporary privilege cooldowns requiring re-training.',
    ],
    briefing: [
      'Judges are procedural stewards, not kings — your role is to guarantee fair hearings, clear written rationales, and proportional remedies.',
      'Prefer corrective remedies (re-training, brief cooldowns) over permanent bans for first-time privilege mistakes.',
      'Document every ruling clearly so future training sets and appeals panels can verify due process.',
    ],
    abuseNote: 'Procedural abuse or unexplained sanctions are appealable to High Appeals and carry strict judicial removal.',
    questions: [
      {
        id: 'jp-1',
        prompt: 'A Tier 4 member misapplied a Straw Man flag twice in one month, both overturned on dispute, with no sign of malice. What is the most proportionate judicial remedy?',
        options: [
          'Permanently ban the user from Iveki.',
          'Pause their Argument Flag privilege and require them to re-pass the Logic & Fallacy training module.',
          'Ignore it completely and hide the dispute logs.',
        ],
        correct: 1,
        explanation: 'Proportional re-training fixes misunderstandings while protecting the community from repeated bad flags.',
      },
      {
        id: 'jp-2',
        prompt: 'Both parties in a dispute start trading personal insults instead of addressing the flagged quote. What is the judge’s job?',
        options: [
          'Join the argument to defend whichever side seems smarter.',
          'Refocus the proceeding strictly on the quoted text and applicable standard, and trim off-topic personal attacks.',
          'Close the dispute without letting the jury vote.',
        ],
        correct: 1,
        explanation: 'Judges keep proceedings orderly and evidence-focused so jurors can reach a fair verdict.',
      },
      {
        id: 'jp-3',
        prompt: 'Why must every judicial ruling include a written rationale citing the rule?',
        options: [
          'To make the process slower.',
          'So affected users understand the decision, appeals panels can audit due process, and rulings build consistent precedent.',
          'Only because the form requires 5 characters.',
        ],
        correct: 1,
        explanation: 'Written rationales create predictable precedent and protect citizens against arbitrary decisions.',
      },
      {
        id: 'jp-4',
        prompt: 'Can a judge overrule a properly constituted blind jury simply because they personally disagree with the verdict?',
        options: [
          'Yes — judges can override any jury anytime.',
          'No — judges enforce due process and jury verdicts; procedural errors go through formal appeal.',
          'Only if the judge has higher reputation than the jurors.',
        ],
        correct: 1,
        explanation: 'Separating judicial procedure from jury verdicts prevents unilateral concentration of power.',
      },
    ],
  },
  {
    tier: 8,
    id: 'deliberation-synthesis',
    name: 'Deliberation Moderator',
    tagline: 'Facilitate legislative debates and synthesize arguments across phases',
    minimumReputation: 350,
    actions: ['deliberation.moderate'],
    unlocks: [
      'Moderate public legislative deliberation threads after citizen proposals advance.',
      'Compile and synthesize citizen arguments, counterarguments, and trade-offs across structured deliberation phases.',
    ],
    briefing: [
      'Every citizen can debate an advancing proposal — your duty is to turn raw debate into a fair, structured synthesis that legislators can evaluate honestly.',
      'Steel-man every major position in the compiled summary, including views you personally oppose.',
      'Group duplicate arguments cleanly, surface unresolved objections, and distinguish empirical evidence from value trade-offs.',
    ],
    abuseNote: 'Omitting major minority arguments or slanting syntheses disqualifies you from deliberation moderation.',
    questions: [
      {
        id: 'ds-1',
        prompt: 'During legislative deliberation, 40 comments repeat the same argument in favor, while 3 detailed comments raise a serious edge case against it. How should your phase synthesis present them?',
        options: [
          'Give 95% of the summary to the popular argument and omit the 3 comments.',
          'Consolidate the repeated argument cleanly AND clearly represent the minority edge case with equal steel-manned precision.',
          'Declare the majority side the winner early.',
        ],
        correct: 1,
        explanation: 'Good synthesis weights clarity and distinct substance rather than sheer comment volume, ensuring minority objections are heard.',
      },
      {
        id: 'ds-2',
        prompt: 'What does "steel-manning" an argument in a deliberation brief mean?',
        options: [
          'Presenting the strongest, clearest, most charitable version of a position — especially one you disagree with.',
          'Quoting the angriest comment from that side verbatim.',
          'Adding your own rebuttal inside their section.',
        ],
        correct: 0,
        explanation: 'Steel-manning gives voters and legislators the clearest view of real trade-offs.',
      },
      {
        id: 'ds-3',
        prompt: 'Who is allowed to participate in debating a proposal during legislative deliberation?',
        options: [
          'Only Tier 8+ moderators and legislators.',
          'Any citizen (0 rep and up) — deliberation moderators organize and synthesize the debate, never gatekeep who may speak.',
          'Only the original proposer.',
        ],
        correct: 1,
        explanation: 'Open citizen deliberation is a foundational right; moderation exists to clarify the debate, not restrict participation.',
      },
      {
        id: 'ds-4',
        prompt: 'When moving a proposal from Phase 1 (Problem Framing) to Phase 2 (Amendments & Trade-offs), what must be clear first?',
        options: [
          'Everyone agrees 100%.',
          'The core problem, proposed change, and main competing concerns have been accurately captured without distortion.',
          'At least 100 comments have been deleted.',
        ],
        correct: 1,
        explanation: 'Phased deliberation progresses by capturing shared clarity on the problem and major trade-offs.',
      },
    ],
  },
  {
    tier: 9,
    id: 'legislative-duty',
    name: 'Legislator',
    tagline: 'Cast formal legislative votes on finalized proposals and rules',
    minimumReputation: 500,
    actions: ['legislation.vote'],
    unlocks: [
      'Hold formal legislative voting privilege on finalized bills, rule changes, flag definitions, and policy thresholds emerging from deliberation.',
    ],
    briefing: [
      'Citizens propose issues and vote on what advances to the agenda; Legislators carry the duty of reading the full deliberation synthesis before casting a binding vote.',
      'Evaluate second-order effects: how could a proposed rule be gamed, abused, or unfairly burden newcomers?',
      'Legislative votes are part of the public civic record — cast informed votes and disclose conflicts of interest.',
    ],
    abuseNote: 'Voting without deliberation review or coordinating bloc abuse violates legislative duty.',
    questions: [
      {
        id: 'ld-1',
        prompt: 'How does citizen agenda voting (Tier 0) differ from legislative voting (Tier 9)?',
        options: [
          'They are the exact same vote.',
          'All citizens can propose rules and vote to advance issues to deliberation; Legislators cast binding votes on finalized legislation after structured debate.',
          'Only Legislators can submit proposals.',
        ],
        correct: 1,
        explanation: 'Citizens control the agenda and debate; trained, trusted Legislators enact finalized bills after deliberation.',
      },
      {
        id: 'ld-2',
        prompt: 'Before voting Yes on a popular new rule change, what is a Legislator’s most important check?',
        options: [
          'Check whether the proposal author is popular.',
          'Review the deliberation synthesis for unintended loopholes, abuse vectors, and impact on newer or minority members.',
          'Vote quickly before reading the counterarguments.',
        ],
        correct: 1,
        explanation: 'Good lawmaking tests rules against adversarial edge cases and minority impact, not just initial popularity.',
      },
      {
        id: 'ld-3',
        prompt: 'A bill directly changes moderation rules for a portal you personally own and are currently in a dispute over. What should you do?',
        options: [
          'Vote secretly without telling anyone.',
          'Disclose the conflict of interest and abstain if you cannot evaluate the site-wide rule impartially.',
          'Lobby jurors to change their minds first.',
        ],
        correct: 1,
        explanation: 'Transparency and abstention on personal conflicts protect institutional legitimacy.',
      },
      {
        id: 'ld-4',
        prompt: 'Why are legislative votes recorded publicly?',
        options: [
          'To shame people who vote No.',
          'Accountability — citizens can inspect how Legislators reason and vote over time.',
          'Because private databases do not exist.',
        ],
        correct: 1,
        explanation: 'Public civic records keep power accountable to the community.',
      },
    ],
  },
  {
    tier: 10,
    id: 'public-office',
    name: 'Public Office Eligibility',
    tagline: 'Eligible to run for elected office, executive roles, and High Appeals',
    minimumReputation: 750,
    actions: ['office.eligible'],
    unlocks: [
      'Eligibility to run for and hold elected public offices in Inora (including President and executive/stewardship roles).',
      'Eligibility to serve on High Appeals panels reviewing contested judicial sanctions and constitutional questions.',
    ],
    briefing: [
      'Public office is a temporary trust granted by citizens — never permanent personal ownership.',
      'Executive and High Appeals roles exist to uphold due process, preserve checks and balances, and protect citizen rights (including proposal rights and fair disputes).',
      'All public office actions remain bound by published rules, transparency, and recall/accountability mechanisms.',
    ],
    abuseNote: 'Abuse of office is subject to constitutional review, recall, and removal.',
    questions: [
      {
        id: 'po-1',
        prompt: 'What is the proper relationship between an elected officeholder (such as President) and citizen proposal rights?',
        options: [
          'Officeholders can permanently disable citizen proposals they find inconvenient.',
          'Citizen rights to propose rules and debate remain protected; officeholders operate within published constitutional limits.',
          'Only officeholders decide what topics citizens may discuss.',
        ],
        correct: 1,
        explanation: 'Foundational citizen rights remain inviolable checks on executive power.',
      },
      {
        id: 'po-2',
        prompt: 'On a High Appeals panel reviewing a contested privilege revocation, what is your mandate?',
        options: [
          'Automatically back the original judge so authority looks strong.',
          'Verify whether proper procedure, proportionality, and evidence were upheld — and overturn the sanction if due process failed.',
          'Retry the case based on personal friendship.',
        ],
        correct: 1,
        explanation: 'High Appeals exists specifically to guard due process and reverse unfair or disproportionate sanctions.',
      },
      {
        id: 'po-3',
        prompt: 'When an emergency site issue requires immediate executive intervention, what must follow?',
        options: [
          'Keep the action secret indefinitely.',
          'Publish a transparent explanation and submit any lasting rule change through normal legislative deliberation.',
          'Bypass all review permanently.',
        ],
        correct: 1,
        explanation: 'Emergency actions must be narrow, transparent, and followed by normal democratic review.',
      },
      {
        id: 'po-4',
        prompt: 'Why is Public Office gated behind both high reputation and training?',
        options: [
          'To ensure candidates have a long, verifiable track record of quality judgment, due process, and community trust before holding institutional power.',
          'To make sure nobody ever runs for office.',
          'Because points alone are harder to count.',
        ],
        correct: 0,
        explanation: 'Reputation + training ensures institutional power goes only to citizens who have demonstrated sustained fairness and competence.',
      },
    ],
  },
]

export const privilegeTiersById = new Map(privilegeTiers.map(item => [item.id, item]))

export function getTierForAction(action) {
  return privilegeTiers.find(item => item.actions.includes(action)) ?? null
}

export async function getPrivilegeLadder(db, actor = null, knownReputation = null) {
  const allActions = privilegeTiers.flatMap(tier => tier.actions)
  const accountId = actor?.id ?? null
  const [{ rows: permRows }, certRows, repRow, autoRepRow] = await Promise.all([
    db.query(
      `SELECT p.action, p.minimum_reputation, p.admits_members, p.training_tier, latest.decision
       FROM iveki.permissions p
       LEFT JOIN LATERAL (
         SELECT decision FROM iveki.privilege_events
         WHERE account_id = $1 AND action = p.action ORDER BY id DESC LIMIT 1
       ) latest ON true
       WHERE p.action = ANY($2::text[])`,
      [accountId, allActions],
    ),
    accountId
      ? db.query(
        `SELECT training_tier, score, total, passed_at, revoked_at
         FROM iveki.privilege_certifications
         WHERE account_id = $1`,
        [accountId],
      ).then(r => r.rows)
      : [],
    knownReputation !== null
      ? { total: Number(knownReputation) }
      : accountId
        ? db.query('SELECT COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = $1', [accountId]).then(r => r.rows[0])
        : { total: 0 },
    accountId
      ? db.query(
        `SELECT COALESCE(sum(amount), 0)::int AS total
         FROM iveki.reputation_events
         WHERE account_id = $1 AND source_key LIKE 'auto:%'`,
        [accountId],
      ).then(r => r.rows[0])
      : { total: 0 },
  ])

  const reputation = Number(repRow?.total ?? 0)
  const automatedRepUsed = Math.max(0, Number(autoRepRow?.total ?? 0))
  const byAction = new Map(permRows.map(row => [row.action, row]))
  const certByTier = new Map(certRows.map(row => [row.training_tier, row]))
  const isSiteAdmin = Boolean(actor?.isSiteAdmin)

  const tiers = privilegeTiers.map(tier => {
    const actionRows = tier.actions.map(action => byAction.get(action)).filter(Boolean)
    const min = actionRows.length
      ? Math.min(...actionRows.map(r => r.minimum_reputation ?? tier.minimumReputation))
      : tier.minimumReputation
    const cert = certByTier.get(tier.id) ?? null
    const trained = Boolean(cert && !cert.revoked_at)
    const trainingRevoked = Boolean(cert && cert.revoked_at)
    const restricted = actionRows.length > 0 && actionRows.every(r => r.decision === 'restrict')
    const granted = actionRows.length > 0 && actionRows.every(r => r.decision === 'grant')
    const repMet = reputation >= min
    const unlocked = Boolean(accountId) && !restricted && (granted || (repMet && trained))
    const readyForTraining = Boolean(accountId) && !restricted && !unlocked && repMet && !trained
    const remainingRep = Math.max(0, min - reputation)
    const progressPercent = min > 0 ? Math.min(100, Math.max(0, Math.round((reputation / min) * 100))) : 100
    return {
      ...tier,
      minimumReputation: min,
      trained,
      trainingRevoked,
      certification: cert,
      restricted,
      granted,
      adminBypass: isSiteAdmin,
      repMet,
      unlocked,
      readyForTraining,
      remainingRep,
      progressPercent,
    }
  })

  const unlockedCount = tiers.filter(t => t.unlocked).length
  const currentTier = [...tiers].reverse().find(t => t.unlocked) ?? null
  const readyTier = tiers.find(t => t.readyForTraining) ?? null
  const nextTier = readyTier ?? tiers.find(t => !t.unlocked && !t.restricted) ?? null

  return {
    reputation,
    automatedRepUsed,
    automatedRepCap,
    citizenRights,
    flagClasses,
    tiers,
    unlockedCount,
    totalTiers: tiers.length,
    currentTier,
    readyTier,
    nextTier,
  }
}

export async function submitPrivilegeTraining(db, actor, tierId, submittedAnswers = {}) {
  if (!actor?.id) throw fail(401, 'Sign in to complete privilege training.')
  const tier = privilegeTiersById.get(tierId)
  if (!tier) throw fail(404, 'That privilege training module could not be found.')

  return transaction(db, async client => {
    const [{ rows: [repRow] }, { rows: permRows }] = await Promise.all([
      client.query('SELECT COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = $1', [actor.id]),
      client.query(
        `SELECT p.action, p.minimum_reputation, latest.decision
         FROM iveki.permissions p
         LEFT JOIN LATERAL (
           SELECT decision FROM iveki.privilege_events
           WHERE account_id = $1 AND action = p.action ORDER BY id DESC LIMIT 1
         ) latest ON true
         WHERE p.action = ANY($2::text[])`,
        [actor.id, tier.actions],
      ),
    ])
    const reputation = Number(repRow?.total ?? 0)
    const min = permRows.length
      ? Math.min(...permRows.map(r => r.minimum_reputation ?? tier.minimumReputation))
      : tier.minimumReputation
    const restricted = !actor.isSiteAdmin && permRows.length > 0 && permRows.every(r => r.decision === 'restrict')
    if (restricted) throw fail(403, 'This privilege is currently restricted on your account.')
    if (!actor.isSiteAdmin && reputation < min) {
      throw fail(403, `You need at least ${min} reputation to take this training (you have ${reputation}).`)
    }

    let score = 0
    const results = tier.questions.map(q => {
      const raw = submittedAnswers[q.id]
      const chosen = raw !== undefined && raw !== '' && /^\d+$/.test(String(raw)) ? Number(raw) : -1
      const correct = chosen === q.correct
      if (correct) score++
      return {
        id: q.id,
        chosen,
        correct,
        correctIndex: q.correct,
        explanation: q.explanation,
      }
    })

    const total = tier.questions.length
    const requiredScore = Math.ceil(total * trainingPassRatio)
    const passed = score >= requiredScore
    let repAwarded = false

    if (passed) {
      await client.query(
        `INSERT INTO iveki.privilege_certifications (account_id, training_tier, version, score, total, passed_at, revoked_at)
         VALUES ($1, $2, 1, $3, $4, now(), NULL)
         ON CONFLICT (account_id, training_tier) DO UPDATE
           SET score = EXCLUDED.score,
               total = EXCLUDED.total,
               passed_at = now(),
               revoked_at = NULL`,
        [actor.id, tier.id, score, total],
      )
      repAwarded = await recordReputation(client, {
        accountId: actor.id,
        sourceKey: `training:${tier.id}`,
        amount: 1,
        reason: `Completed Tier ${tier.tier} training: ${tier.name}`,
      })
    }

    return {
      tier,
      passed,
      score,
      total,
      requiredScore,
      repAwarded,
      results,
    }
  })
}
