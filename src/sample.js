const text = (value, ...marks) => ({
  type: 'text',
  text: value,
  ...(marks.length && { marks: marks.map((type) => ({ type })) }),
})
const p = (...parts) => ({
  type: 'paragraph',
  content: parts.map((part) => (typeof part === 'string' ? text(part) : part)),
})
const clause = (number, ...parts) => ({
  attrs: { first: -8.47, indent: 0 },
  ...p(text(number, 'bold'), '\u00a0\u00a0\u00a0', ...parts),
})
const heading = (label, level = 2) => ({ type: 'heading', attrs: { level }, content: [text(label)] })
const term = (name) => text(name, 'bold')

export const blank = () => ({ type: 'doc', content: [{ type: 'paragraph' }] })
export function sample() {
  return {
    type: 'doc',
    content: [
      heading('Master Services Agreement', 1),
      p(
        'This Master Services Agreement (the “',
        term('Agreement'),
        '”) is made on 1\u00a0September\u00a02026 between ',
        term('Meridian Labs AG'),
        ' (the “',
        term('Client'),
        '”) and ',
        term('Aster Studio Ltd'),
        ' (the “',
        term('Provider'),
        '”).',
      ),
      heading('1. Scope of Services'),
      clause(
        '1.1',
        'The Provider shall perform the design and development services described in Schedule A (the “',
        term('Services'),
        '”) in accordance with the milestones set out in that schedule.',
      ),
      clause(
        '1.2',
        'The Contractor shall deliver the completed work to the Client for review at the end of each milestone. The Client shall provide written feedback within ten business days.',
      ),
      heading('2. Fees and Payment'),
      clause(
        '2.1',
        'The Client shall pay the fees set out in Schedule A within thirty days of receiving a valid invoice. The Provider shall invoice the Client on completion of each milestone.',
      ),
      clause(
        '2.2',
        'If this Agreement ends under Section 9 (Termination), the Client shall pay for all Services performed up to the date of termination.',
      ),
      heading('3. Confidentiality'),
      clause(
        '3.1',
        'Each party shall use the other party’s confidential information solely to perform its obligations under this Agreement.',
      ),
      clause(
        '3.2',
        'A party may disclose confidential information in the event that a court orders disclosure. Where permitted, that party shall give the other party prompt written notice.',
      ),
      heading('4. Intellectual Property'),
      clause(
        '4.1',
        'On payment of the corresponding invoice, the Provider assigns to the Client its rights in the original designs created for that milestone. Each party retains ownership of its pre-existing materials.',
      ),
      heading('5. Term and Termination'),
      clause(
        '5.1',
        'This Agreement begins on the date stated above and continues until the Services are complete. Either party may end this Agreement on thirty days’ written notice.',
      ),
      heading('6. Governing Law'),
      clause(
        '6.1',
        'The parties agree that Swiss law governs this Agreement. They submit disputes to the courts of Zurich.',
      ),
      heading('Schedule A. Deliverables'),
      p(
        'The Provider shall deliver a working prototype by 30\u00a0September\u00a02026 for CHF\u00a08,000 and a tested release by 30\u00a0November\u00a02026 for CHF\u00a012,000.',
      ),
    ],
  }
}
