import { valid, spell } from './contracts.ts'

// Keep the source untouched. Each cleaned segment points back to its original offsets.
export function cleanSource(s: string) {
  return s
    .replace(/\[(?:\d{1,3}(?:[,\s–-]+\d+)*|citation needed|edit|note \d+)\]/gi, '')
    .replace(/(?<=[.!?,”")\d])(?:\[[a-z]\])+/g, '')
    .replace(/(?<=[.!?,])(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, '')
    .replace(/([.!?])(?=[A-Z][a-z])/g, '$1 ')
    .replace(/[\t ]+/g, ' ')
    .trim()
}
export function segments(raw: string) {
  const rows: { start: number; end: number; text: string }[] = []
  let start = 0
  const push = (end: number) => {
    const text = cleanSource(raw.slice(start, end))
      .replace(/^["“]|[”"]$/g, '')
      .replace(/[.?!]$/, '')
    if (text) rows.push({ text, start, end })
    start = end
  }
  for (const m of raw.matchAll(
    /[.!?](?:["”’])?(?:(?:\[(?:\d{1,3}|[a-z]|citation needed)\])|[¹²³⁴⁵⁶⁷⁸⁹⁰])*(?=\s+["“(A-Z0-9]|[A-Z][a-z]|$)/g,
  )) {
    if (
      /(?:\b(?:[A-Z]|Mr|Mrs|Dr|Prof|Ms|St|Jr|Sr|vs|etc)|e\.g|i\.e)$/.test(
        raw.slice(Math.max(start, m.index - 8), m.index),
      )
    )
      continue
    push(m.index + m[0].length)
  }
  push(raw.length)
  return rows
}
const irregular: Record<string, string> = {
  began: 'begin',
  became: 'become',
  built: 'build',
  bought: 'buy',
  brought: 'bring',
  cast: 'cast',
  chose: 'choose',
  cut: 'cut',
  drew: 'draw',
  drank: 'drink',
  drove: 'drive',
  dug: 'dig',
  fell: 'fall',
  flew: 'fly',
  found: 'find',
  gave: 'give',
  got: 'get',
  grew: 'grow',
  had: 'have',
  heard: 'hear',
  held: 'hold',
  kept: 'keep',
  knew: 'know',
  laid: 'lay',
  led: 'lead',
  left: 'leave',
  made: 'make',
  met: 'meet',
  ran: 'run',
  read: 'read',
  rode: 'ride',
  rose: 'rise',
  sang: 'sing',
  saw: 'see',
  sent: 'send',
  set: 'set',
  sold: 'sell',
  spoke: 'speak',
  spent: 'spend',
  split: 'split',
  stood: 'stand',
  taught: 'teach',
  took: 'take',
  used: 'use',
  went: 'go',
  won: 'win',
  wore: 'wear',
  wrote: 'write',
}
const verbs = new Set(
  'capture regulate wash plant cultivate scatter bend release melt expand escape orbit illuminate dissolve erupt carry pollinate sketch photograph polish focus dissolve disappear hunt absorb act add allow appear apply arrive attract become begin bind block bounce break build call carry cause change choose circle collect combine compare compress connect contain control convert cover create cross cut define deliver describe design detect develop direct discover distribute divide draw drive drop emit enable enter explain extend face fall feed filter fit flow follow form freeze generate give grow guide hang have heat help hold include increase indicate invent join keep lead leave lift live lose make mark measure mix move open pass pick place play power prepare prevent produce protect provide pull pump push reach record reduce reflect release remove replace require rise rotate run select send separate serve shape show spin spread stabilize start stop store study support take teach transform transmit transport travel turn use vary visit work write'.split(
    ' ',
  ),
)
const past = (v: string) => Object.hasOwn(irregular, v) || /ed$/.test(v)
function verb(v: string) {
  return (
    Object.hasOwn(irregular, v) ||
    verbs.has(v) ||
    /^[a-z]{3,}ed$/.test(v) ||
    (/s$/.test(v) &&
      [v.slice(0, -1), v.slice(0, -2), v.replace(/ies$/, 'y')].some((w) => verbs.has(w)))
  )
}
function base(v: string) {
  if (Object.hasOwn(irregular, v)) return irregular[v]
  if (/ied$/.test(v)) return v.slice(0, -3) + 'y'
  const stem = v.replace(/ed$|s$/, '')
  return verbs.has(stem + 'e') ? stem + 'e' : stem
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const article = /^(?:an?|the|each|its|their|his|her|our|one|some|several)\s+/i
const generic =
  /^(?:they|there|that|this|these|those|which|who|he|she|you|nobody|nothing|each|other|some|many|all|also|it|we|one|thing|people|member|team|group|crew|person|students?|audience|visitors|recording|story|club|operator|volunteers|field|aspect|time|use|copy|end|result|example|way|part|first|last|later|place|something|information|more|any|what|type|kind|number|others|form|work|fact|role|most|name|both|various|following|series|franchise|original|final|room|order|system|case|collectively|problem|edge|starting|stopping|space|piece|image|view|points|point|order|step|role|effect|range|blue|black|red|white|process|line|new|much|most|every|world)$/i
const modifiers =
  /^(?:(?:large|small|little|long|short|bright|dark|black|white|blue|green|red|old|new|wide|empty|original|final|entire|first|second|single|separate|different|several|main|last|finished|early|later|special|removable|sharp|wooden|disused|simple|strong|heavy|lightweight|thin|tiny|local|important|planned|spoken|large-scale|modern|major|various|distant|fresh|full|young|common|ordinary)\s+)+/i
function noun(s: string) {
  const term = s
    .trim()
    .replace(article, '')
    .replace(/^["“]|[”"]$/g, '')
  if (/^[A-Z]/.test(term)) return term
  return term.replace(modifiers, '')
}
export function genericSubject(s: string) {
  return generic.test(noun(s))
}
export type Suggest = (answer: string, choices: string[], weight: number) => void
export function harvest(sentence: string, emit: Suggest) {
  const offer = (raw: string, defs: string[], score = 0) => {
    const a = noun(raw)
    if (
      (/\bof the\b/i.test(a) && !/[A-Z].* of the [A-Z]/.test(a)) ||
      !valid(a) ||
      generic.test(a) ||
      a.split(' ').length > 4 ||
      /\b(?:and|or|by|who|on|with|from|was|were|when|for|before|after|while|to|not|never|that|it|would|could|may|should|has|had|in|during|as|also|is|are|its|their|can|will)\b/i.test(
        a,
      ) ||
      /['’]s\b|\b(?:some|different|various|these|those|standing|such|each|also|collectively|usually|generally|typically|later|before|then|said|after|through)\b|ly$|^(?:the |an? )/i.test(
        a,
      )
    )
      return
    const clues = defs
      .filter(
        (d) =>
          !/^(?:as well as|with |and |or |generally similar|what did .{24,} (?:on|along|in|for|at|through)\?|ran too long|what ran too long|what did the \w+ use\?)/i.test(
            d,
          ) &&
          !/\b(?:just|very|as|through|about|outside|different problem|who|whose|because|including|still|also|an? |became|to write)\??$|^what did the \w+ \w+\?|^(?:what |who )?(?:depicted|recorded|used|held|found) (?:contain|include|is|are)|^(?:what |who )?(?:did|have|has|was|were) (?:it|they)\b/i.test(
            d,
          ),
      )
      .map((d) => cap(d.trim().replace(/[.,;]+$/, '')))
      .filter(
        (d) =>
          d.length >= 9 &&
          d.length <= 91 &&
          !/\b(?:its|their|his|her|them|this|these|those|they|which|it|and|the|a|an|of|by|with|on|in|from|to|for)\s*[?.]?$|[{}<>[\]]|\b(?:its|their|them|this|these|those|they|it|his|her)\b/i.test(
            d,
          ),
      )
    if (clues.length) emit(a, [...new Set(clues)], score + (spell(a).length <= 11 ? 0.25 : 0))
  }
  const s = sentence
    .replace(
      /^(?:Today|Yesterday|Tomorrow|Now|Recently|Currently|Later|Meanwhile|Finally|Previously|Originally|Before [^,]+|After [^,]+|During [^,]+|In [^,]+|At [^,]+|On [^,]+|By \d{4}),\s+/i,
      '',
    )
    .replace(/^(The |A |An )/, (m) => m.toLowerCase())
  // Named works followed by a year, including numbered installments.
  for (const m of s.matchAll(/\b([A-Z][a-z]+ [IVX]+):\s+([^(),:]+?)\s*\((\d{4})\)/g))
    offer(m[2], [m[1] + ', released in ' + m[3], m[3] + ' title of ' + m[1]], 0.55)
  for (const m of s.matchAll(
    /(?:^|, |: | and | films | titled | retitled )([A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|and|of|the)){0,4}) \((\d{4})\)/g,
  )) {
    if (!s.includes(': ' + m[1])) offer(m[1], ['Title listed for ' + m[2]], -0.5)
  }
  for (const m of s.matchAll(
    /\b(?:in|on|with|of|from|at|through) (?:the |a |an )?(?:\w+ ){0,2}([\w-]+), which ([\w' -]{10,76})(?=,|$)/g,
  )) {
    if (!/^(?:it|they|he|she)\b/i.test(m[2])) offer(m[1], [m[2]], 0.5)
  }
  for (const m of s.matchAll(
    /\b(?:a |an |the )?([A-Z][\w-]+(?: [A-Z][\w-]+){0,2}), (?:who |which )?(?:are |is )?([a-z][^,;]{10,70})(?= who | which |, and |;|$)/g,
  )) {
    if (!/^(?:\w+ing |\b(?:his|her) )|\b(?:was|were|has|had|and|its|which)\b/.test(m[2]))
      offer(m[1], [m[2]], 0.25)
  }
  for (const m of s.matchAll(/\b([A-Z][a-z-]+(?: [A-Z][a-z-]+){0,2}) \(or ["'“]([^)"'”]+)["'”]\)/g))
    offer(
      m[2],
      [...(spell(m[2]).startsWith(spell(m[1])) ? [] : ['Alternative name for ' + m[1]])],
      0.35,
    )
  for (const m of s.matchAll(
    /(?:such as|including) (?:the )?((?:[\w-]+ ){0,2}[\w-]+) and ([\w-]+)(?=,|$)/g,
  )) {
    const kind = s.slice(0, m.index).match(/([\w-]+ [\w-]+) $/)?.[1]
    if (kind) offer(m[2], ['One of the ' + kind + ' mentioned alongside ' + m[1]], 0.1)
  }
  const app = /^(?:its |the |a |an )?([\w -]{3,38}), ([A-Z][\w -]{1,32}), (.+)$/.exec(s)
  if (app)
    offer(app[2], ['Name of the ' + app[1] + ' who ' + app[3].split(/ at |,| because /)[0]], 0.3)
  for (const m of s.matchAll(
    /(?:by |^)([A-Z][\w'-]*(?: [A-Z][\w'-]*){0,2}), (?:the |an? )?([^,]{4,55}?)(?:,|$)/g,
  )) {
    if (!/\b(?:was|is|were|are|and)\b/.test(m[2])) offer(m[1], [m[2]], 0.2)
  }
  for (const m of s.matchAll(
    /(?:the |^)([A-Z][\w-]+), (?:who |which )?([^,]{10,90})(?=, and |$)/g,
  )) {
    if (!/^(?:\w+ing |his |her )|\b(?:was|were|has|had)\b/.test(m[2])) offer(m[1], [m[2]], 0.1)
  }
  for (const m of s.matchAll(
    /\b(?:known as|called|named|referred to as) (?:the )?["“]?([A-Z][a-z-]+(?: [A-Z][a-z]+)*)/g,
  )) {
    const what = s
      .slice(0, m.index)
      .split(/ is (?:a |an |the )?|, /)
      .at(-1)!
      .trim()
    if (what.length < 52 && !/^(?:also|often|collectively)$/i.test(what))
      offer(m[1], ['Name for ' + (/^[a-z]+ [a-z]+$/.test(what) ? 'a ' : '') + what], 0.15)
  }
  const authored =
    /\b(?:created|designed|written|invented|founded|directed|discovered|built|developed|painted|composed) by ([A-Z][\w'-]*(?: [A-Z][\w'-]*){0,2})/.exec(
      s,
    )
  if (authored) {
    const act = authored[0].split(' ')[0],
      subject = s
        .slice(0, authored.index)
        .replace(/\b(?:was|is|were|are)\s*$/, '')
        .trim()
    const name = subject.split(/ (?:is|was|began|started) /)[0]
    offer(
      authored[1],
      [
        'Who ' +
          ({ written: 'wrote', built: 'built' }[act] || act) +
          ' ' +
          (/ (?:began|started) as /.test(subject)
            ? subject.split(/ (?:began|started) as /)[1] + ' for ' + name
            : name) +
          '?',
        ...(/ (?:began|started) as /.test(subject)
          ? [
              'Who ' +
                ({ written: 'wrote', built: 'built' }[act] || act) +
                ' ' +
                subject.split(/ (?:began|started) as /)[1] +
                '?',
            ]
          : []),
      ],
      0.5,
    )
  }
  const alias = /\b([a-z]{4,}) \(([a-z]{3,})\)/g
  for (const m of s.matchAll(alias)) offer(m[1], ['Another term for ' + m[2]], 0.2)
  for (const m of s.matchAll(
    /(?:^|, )([A-Z][a-z]+), (?:later )?(?:retitled|renamed) (.+?)(?:,|$)/g,
  ))
    offer(m[1], ['Earlier name of ' + m[2]])
  const examples =
    /\b([\w-]+(?: [\w-]+)?) such as (?:the )?((?:[\w-]+ )?[A-Z][a-z]+(?: [A-Z][a-z]+)?)(?:,|$)/g
  for (const m of s.matchAll(examples)) offer(m[2], ['Example of ' + m[1]], 0.25)
  const enumeration =
    /^(.{3,30}) (?:includes|contains|features|uses) (.{5,90}), (.{4,50}), and (.{4,43})$/.exec(s)
  if (enumeration) {
    const [, group, first, second, third] = enumeration
    offer(group, [first + ' and ' + second + ' are examples'], 0.3)
    offer(second, ['What accompanies ' + first + ' in ' + group.toLowerCase() + '?'])
    offer(third, ['Alongside ' + second + ' in ' + group.toLowerCase()])
  }
  const awards =
    /\b(?:nominated for|winner of|awarded) (?:the )?([A-Z][\w-]+(?: [A-Z][\w-]+){0,2}), with (\w+) going to (.+)/.exec(
      s,
    )
  if (awards) offer(awards[1], [awards[2] + ' went to ' + awards[3]], 0.25)
  const grouping =
    /^(.{3,35}), (?:collectively )?(?:referred to|known) as ["“](.+?)["”], (?:were|are) (.+?)(?:,|$)/.exec(
      s,
    )
  if (grouping)
    offer(
      grouping[2],
      ['Collective name for ' + grouping[1].replace(/^All /, '').toLowerCase() + ' ' + grouping[3]],
      0.6,
    )
  const sale = /^(.+?) sold (.+?) to (.+?)(?:,|$)/.exec(s)
  if (sale) {
    offer(sale[2], ['What did ' + sale[1] + ' sell to ' + sale[3] + '?'], 0.6)
    offer(sale[3], ['Buyer of ' + sale[2] + ' from ' + sale[1]], 0.45)
  }
  const because = /^(.{2,32}?) (?:is|was|are|were) (.{2,25}) (?:because of|due to) (.+)/i.exec(s)
  if (because) offer(because[3], ['What made ' + because[1] + ' ' + because[2] + '?'], 0.4)
  for (const m of s.matchAll(
    /\b(\w+ \w+) (?:between|among) (\w+) is (?:common|possible|enabled) (?:due to|because of|through) (.+)$/g,
  )) {
    offer(m[1], ['Made possible by ' + m[3] + ' between ' + m[2]], 0.25)
  }
  for (const m of s.matchAll(
    /\b(?:the |a )?([\w-]+(?: [\w-]+)?) (?:are|is) (?:intended|designed) to be (.+?): (.+)$/g,
  ))
    offer(m[1], ['Intended to be ' + m[2] + ' — ' + m[3]])
  const stripped = s.replace(/\s*\([^()]{1,60}\)/g, '').replace(/, (?:which|who) .+$/, '')
  const def = /^(.{2,42}?) (is|was|are|were) (.+)$/i.exec(stripped)
  if (def) {
    const [, subject, aux, desc] = def
    const short = desc.split(/, |; | (?:but|and|which|that) /)[0]
    if (!/^(?:not|never|one of|a kind of|a type of)\b/i.test(desc)) {
      const clean = desc.split(/, |; | (?:but|and) /)[0]
      const choices = [clean, short].filter(
        (d) => d.length < 80 && !/^(?:one|generally|often|also|only|a |an |the )?[^ ]+$/i.test(d),
      )
      if (choices.length) offer(subject, choices, 0.32)
    }
    const passive = /^([a-z]+(?:ed|en)|built|known|made|held|found) by (.+)$/i.exec(short)
    if (passive)
      offer(passive[2], ['By whom ' + aux + ' ' + subject + ' ' + passive[1] + '?'], 0.22)
  }
  for (let clause of stripped.split(
    /[,;] (?:while |so |but |whereas |and )?|; | and (?=(?:a|an|the) )/,
  )) {
    clause = clause.trim().replace(/^(?:while|although|but|so|and) /i, '')
    if (
      /\b(?:never|not|cannot|may|might|would|could|can|must|should|without having)\b/.test(clause)
    )
      continue
    const words = clause.split(/\s+/)
    const j = words.findIndex(
      (word, i) =>
        i > 0 &&
        i < 10 &&
        i < words.length - 1 &&
        verb(word) &&
        !(i > 1 && modifiers.test(words[i - 1] + ' x') && verb(words[i + 1])) &&
        !(word.endsWith('ed') && verb(words[i + 1])) &&
        !article.test(words[i - 1] + ' ') &&
        !/^(?:and|of|to|by|in|on|for)$/.test(words[i - 1]),
    )
    if (j < 1) continue
    const v = words[j],
      subject = words
        .slice(0, j)
        .join(' ')
        .replace(/ (?:also|later|often|[a-z]{3,}ly)$/, '')
    if (
      /(?:ly|ed)$/.test(subject) ||
      /\b(?:is|was|are|were|has|have|had|be|been|that|who|when|how|because|before|after|to|which|as|while|did|than)\b/i.test(
        subject,
      ) ||
      /^(?:it|they|we|he|she|that|this)\b/i.test(subject)
    )
      continue
    const head = subject.split(/ (?:on|near|outside|at|under|with|of|in) /)[0]
    const tail = words
      .slice(j + 1)
      .join(' ')
      .split(/ (?:because|and|without|so that|using|although) /)[0]
    const action = v + ' ' + tail
    const brief = action.split(
      / (?:during|before|after|while|to (?:show|suggest|fit|make|keep)|along|when) /,
    )[0]
    const role =
      /\b(?:writer|artist|painter|director|operator|curator|illustrator|mechanic|composer|designer|scientist|maker|engineer|producer|photographer|teacher|librarian|conductor|binder|editor|student|explorer|pilot|gaffer|cinematographer|researcher|author|singer|physician|driver|doctor|chef|ranger|typesetter|proofreader)s?$/i.test(
        head,
      )
    const named = /^[A-Z][a-z]+(?: [A-Z][a-z]+)*$/.test(head)
    const who =
      role ||
      (named &&
        /^(?:invented|created|designed|wrote|drew|sketched|photographed|painted|published|founded|taught|composed|discovered)$/.test(
          v,
        ))
    if (
      !/^(?:has|had|said|called|wanted|asked|helped|made|got|gave|saw|began|took)$/.test(v) &&
      !/^(?:a |an |the )?(?:it|all|each|that|they|one|other|although|after|before|when)\b/i.test(
        subject,
      )
    ) {
      const choices = [brief, action].filter(
        (d) =>
          d.length >= 10 &&
          d.length <= 73 &&
          !/\b(?:he|she|his|her|who|which|how|that)\b/i.test(d) &&
          !/^(\w+) (?:a |an |the )?(?:problem|place|use|copy|part|result|difference|effect|role|way|development)$/i.test(
            d,
          ),
      )
      offer(
        head,
        choices.flatMap((d) => (named && !who ? [d] : [(who ? 'Who ' : 'What ') + d + '?', d])),
        0.42,
      )
    }
    const bare = /^([a-z][\w-]*s) (for|to|in|on|with|from|during|at) (.+)$/.exec(tail)
    if (bare && past(v) && !/^(\w+) of /.test(tail) && subject.length < 28) {
      const stem = base(v)
      const detail = bare[3].split(/,| and /)[0]
      if (verbs.has(stem) || Object.hasOwn(irregular, v))
        offer(
          bare[1],
          [
            'What did ' +
              subject.replace(/^[A-Z][a-z]+s$/, (w) => w.toLowerCase()) +
              ' ' +
              stem +
              ' ' +
              bare[2] +
              ' ' +
              detail +
              '?',
            ...(v.endsWith('ed')
              ? [
                  cap(v) +
                    ' by ' +
                    subject.replace(/^[A-Z][a-z]+s$/, (w) => w.toLowerCase()) +
                    ' ' +
                    bare[2] +
                    ' ' +
                    detail,
                ]
              : []),
          ],
          0.45,
        )
    }
    const transport = /^(?:on|in|through|by|with) (?:an? |the )?([\w-]+) for (.{4,47})/.exec(tail)
    if (transport && Object.hasOwn(irregular, v))
      offer(
        transport[1],
        [
          'What did ' +
            subject +
            ' ' +
            base(v) +
            ' ' +
            tail.split(' ')[0] +
            ' for ' +
            transport[2] +
            '?',
        ],
        0.38,
      )
    const obj =
      /^(?:an?|the) ([\w'-]+(?: [\w'-]+){0,3}?)(?= (?:to|for|with|during|on|at|by|in|into|about|of|from|outside|under|along|through|onto|over|before|after|who|that|which|steady)\b|$)(.*)/.exec(
        tail,
      )
    if (
      obj &&
      subject.length < 36 &&
      past(v) &&
      !/^its |^a different|^one |^that /i.test(subject) &&
      !/\b(?:that|who|which|him|her|its|them)\b/.test(obj[2])
    ) {
      const rest = obj[2].split(/ (?:during|before|after|when) /)[0]
      const word = base(v)
      if (
        (verbs.has(word) || Object.hasOwn(irregular, v)) &&
        !/^(?:take|begin|have|give|make|hear|say|ride|follow|lead|get|see|run|stand|become)$/.test(
          word,
        )
      ) {
        const question =
          'What did ' + subject.replace(/^[A-Z][a-z]+s$/, (s) => s.toLowerCase()) + ' ' + word
        offer(obj[1], [question + rest + '?'].filter(Boolean), rest.length > 8 ? 0.26 : -0.05)
      }
    }
    const location =
      /\b(?:on|in|at|along|through|onto|under|outside|with|beside) (?:an? |the )?([\w-]+(?: [\w-]+){0,2})$/.exec(
        tail,
      )
    if (
      location &&
      location.index === 0 &&
      Object.hasOwn(irregular, v) &&
      !/^it|^they/.test(subject)
    ) {
      const [prep] = tail.split(' ')
      offer(location[1], ['What did ' + subject + ' ' + base(v) + ' ' + prep + '?'], 0.32)
    }
    if (
      location &&
      location.index > 0 &&
      subject.length < 30 &&
      past(v) &&
      !/\b(?:to|and|of|that|for)\b/.test(location[1])
    ) {
      const phrase = subject + ' ' + v + ' ' + tail.slice(0, location.index).trim()
      const prep = location[0].split(' ')[0]
      if (
        (verbs.has(base(v)) || Object.hasOwn(irregular, v)) &&
        phrase.length < 68 &&
        !/^(?:what|they|it|that|its)\b/i.test(phrase)
      )
        offer(
          location[1],
          [
            'What did ' +
              subject +
              ' ' +
              base(v) +
              ' ' +
              tail.slice(0, location.index).trim() +
              ' ' +
              prep +
              '?',
          ],
          0.03,
        )
    }
  }
}
