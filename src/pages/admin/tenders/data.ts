import type { Filters, Stage } from './types'

/** GovPosts category slugs (from its Tenders API reference). */
export const CATEGORIES = [
  { value: 'software-it', label: 'Software & IT' },
  { value: 'professional-consulting', label: 'Professional & consulting' },
  { value: 'training', label: 'Training' },
  { value: 'engineering', label: 'Engineering' },
  { value: 'construction-civil', label: 'Construction & civil' },
  { value: 'security', label: 'Security' },
  { value: 'cleaning-hygiene', label: 'Cleaning & hygiene' },
  { value: 'medical-health', label: 'Medical & health' },
  { value: 'transport-fleet', label: 'Transport & fleet' },
  { value: 'catering', label: 'Catering' },
  { value: 'supplies-stationery', label: 'Supplies & stationery' },
  { value: 'other', label: 'Other' },
]

export const PROVINCES = [
  { value: 'gauteng', label: 'Gauteng' },
  { value: 'western-cape', label: 'Western Cape' },
  { value: 'kwazulu-natal', label: 'KwaZulu-Natal' },
  { value: 'eastern-cape', label: 'Eastern Cape' },
  { value: 'free-state', label: 'Free State' },
  { value: 'limpopo', label: 'Limpopo' },
  { value: 'mpumalanga', label: 'Mpumalanga' },
  { value: 'north-west', label: 'North West' },
  { value: 'northern-cape', label: 'Northern Cape' },
]

export const STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'awarded', label: 'Awarded' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
]

export const categoryLabel = (slug?: string) => CATEGORIES.find((c) => c.value === slug)?.label ?? slug
export const provinceLabel = (slug?: string) => PROVINCES.find((p) => p.value === slug)?.label ?? slug

export const TECH_FILTERS: Filters = {
  q: '',
  category: 'software-it',
  province: '',
  status: 'open',
  closingWithin: 'any',
  buyer: '',
  buyerName: '',
}

/**
 * One-click searches for the kind of work a small software business can
 * deliver. Keywords search title, description and buyer (all words must match).
 */
export const TECH_SEARCHES: { label: string; filters: Partial<Filters> }[] = [
  { label: 'All Software & IT', filters: { q: '', category: 'software-it' } },
  { label: 'Website', filters: { q: 'website', category: '' } },
  { label: 'Software development', filters: { q: 'software development', category: '' } },
  { label: 'System / application', filters: { q: 'system', category: 'software-it' } },
  { label: 'Mobile app', filters: { q: 'app', category: 'software-it' } },
  { label: 'Cloud / hosting', filters: { q: 'cloud', category: '' } },
  { label: 'Microsoft / Azure', filters: { q: 'microsoft', category: '' } },
  { label: 'Data / BI', filters: { q: 'data', category: 'software-it' } },
  { label: 'ICT support', filters: { q: 'ICT', category: '' } },
  { label: 'IT training', filters: { q: 'computer', category: 'training' } },
]

export const STAGES: { value: Stage; label: string; hint: string }[] = [
  { value: 'watching', label: 'Watching', hint: 'Looks interesting' },
  { value: 'reviewing', label: 'Reviewing', hint: 'Reading the documents, go / no-go' },
  { value: 'bidding', label: 'Bidding', hint: 'Preparing the submission' },
  { value: 'submitted', label: 'Submitted', hint: 'Waiting for the outcome' },
  { value: 'won', label: 'Won', hint: '' },
  { value: 'lost', label: 'Lost', hint: 'Ask for a debrief' },
  { value: 'no-bid', label: 'No bid', hint: 'Decided not to bid' },
]
export const ACTIVE_STAGES: Stage[] = ['watching', 'reviewing', 'bidding', 'submitted']

/** Go / no-go questions for one tender. */
export const BID_CHECKS = [
  { id: 'scope', label: 'The scope is work we can deliver well (software, web, cloud, data)' },
  { id: 'docs', label: 'Tender documents downloaded and read in full, including the specification' },
  { id: 'eligibility', label: 'We meet every mandatory requirement (registrations, experience, certifications)' },
  { id: 'briefing', label: 'Compulsory briefing session: none, or we can attend' },
  { id: 'time', label: 'Enough time before closing to prepare a strong bid' },
  { id: 'references', label: 'We have relevant references or past work to show' },
  { id: 'capacity', label: 'We have the people and hours to deliver, alongside the day job' },
  { id: 'price', label: 'We can price it to win and still make money' },
  { id: 'forms', label: 'Standard bidding forms (SBDs) completed and signed' },
  { id: 'submission', label: 'Submission method understood (portal, email, box) and deadline in the calendar' },
]

export interface ReadinessItem {
  id: string
  group: 'First' | 'Company' | 'Compliance' | 'Bid pack'
  label: string
  detail: string
  link?: { label: string; url: string }
}

/** Generic setup steps for a small supplier to government. Your own status lives in your private state. */
export const READINESS: ReadinessItem[] = [
  {
    id: 'employer',
    group: 'First',
    label: 'Employer permission and conflict check',
    detail:
      'Check your employment contract for outside-work, moonlighting and conflict-of-interest clauses, and get written permission. Don’t bid against your employer or use anything learnt at work.',
  },
  {
    id: 'cipc',
    group: 'Company',
    label: 'Register a company (CIPC) and file beneficial ownership',
    detail: 'A (Pty) Ltd is the usual vehicle. CSD now checks beneficial-ownership compliance with CIPC.',
    link: { label: 'CIPC', url: 'https://www.cipc.co.za/' },
  },
  {
    id: 'bank',
    group: 'Company',
    label: 'Business bank account and bank confirmation letter',
    detail: 'Bid documents and CSD ask for banking details in the company’s name.',
  },
  {
    id: 'sars',
    group: 'Compliance',
    label: 'SARS registration and a tax compliance status (TCS) PIN',
    detail: 'Organs of state check your tax compliance before awarding. Register for VAT if and when it’s required.',
    link: { label: 'SARS eFiling', url: 'https://www.sarsefiling.co.za/' },
  },
  {
    id: 'csd',
    group: 'Compliance',
    label: 'Central Supplier Database (CSD) registration',
    detail: 'Mandatory for all spheres of government: no CSD number, no award. Keep it up to date.',
    link: { label: 'csd.gov.za', url: 'https://www.csd.gov.za/' },
  },
  {
    id: 'bbbee',
    group: 'Compliance',
    label: 'B-BBEE sworn affidavit (EME, turnover under R10 million)',
    detail:
      'Used to claim preference points for specific goals. Most tenders are scored 80/20 (price/preference) up to R50 million. A wrongly completed affidavit can cost you the points.',
  },
  {
    id: 'coida',
    group: 'Compliance',
    label: 'Compensation Fund (COIDA) letter of good standing',
    detail: 'Often asked for in service tenders once you have employees.',
  },
  {
    id: 'profile',
    group: 'Bid pack',
    label: 'Company profile and capability statement',
    detail:
      'Two pages: what you do, for whom, how, and your team’s credentials (your Azure certifications count here).',
  },
  {
    id: 'references',
    group: 'Bid pack',
    label: 'References and case studies',
    detail:
      'Contactable references with project value and dates. Start small — RFQs and sub-contracting build the track record.',
  },
  {
    id: 'cvs',
    group: 'Bid pack',
    label: 'CVs and certificates for everyone you’ll name',
    detail: 'Functionality scoring often weighs key personnel heavily.',
  },
  {
    id: 'pricing',
    group: 'Bid pack',
    label: 'Rate card and pricing template',
    detail: 'Day rates, VAT treatment and a costing sheet you can reuse, so pricing isn’t rushed at the deadline.',
  },
  {
    id: 'templates',
    group: 'Bid pack',
    label: 'Reusable templates: methodology, project plan, SBD pack',
    detail:
      'A methodology and plan you adapt per tender, plus the standard bidding forms filled with your company details.',
  },
  {
    id: 'insurance',
    group: 'Bid pack',
    label: 'Professional indemnity insurance quote',
    detail: 'Some IT tenders require it; know the cost before you need it.',
  },
  {
    id: 'channels',
    group: 'Bid pack',
    label: 'Watch the portals GovPosts doesn’t cover',
    detail:
      'GovPosts reads National Treasury eTenders, which misses most municipalities and state-owned entities. Add the SITA, municipal and SOE portals you care about.',
  },
]
