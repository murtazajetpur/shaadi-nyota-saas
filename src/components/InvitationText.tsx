import { Fragment } from 'react';
import { splitInvitationText } from '../lib/invitationTextLinks';
import './InvitationText.css';

/** Renders couple-entered text as plain text plus safe, clickable web links. */
export default function InvitationText({ text }: { text: string }) {
  return <>{splitInvitationText(text).map((part, index) => part.href ? (
    <a key={index} className="invitation-text-link" href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>
  ) : <Fragment key={index}>{part.text}</Fragment>)}</>;
}
