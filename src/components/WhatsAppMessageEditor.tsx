import { useRef, useState } from 'react';
import {
    defaultWhatsAppInviteMessage,
    defaultWhatsAppReminderMessage,
    formatWhatsAppSharingMessage,
    whatsAppInviteEmojis,
    whatsAppInviteVariables,
    type WhatsAppInviteMessageValues,
} from '../data/whatsappInviteMessages';

type MessageField = 'inviteMessage' | 'reminderMessage';

export default function WhatsAppMessageEditor({ messages, previewValues, onChange }: {
    messages: Record<MessageField, string>;
    previewValues: WhatsAppInviteMessageValues;
    onChange: (field: MessageField, value: string) => void;
}) {
    const [field, setField] = useState<MessageField>('inviteMessage');
    const editorRef = useRef<HTMLTextAreaElement>(null);
    const invite = field === 'inviteMessage';
    const value = messages[field];
    const defaultMessage = invite ? defaultWhatsAppInviteMessage : defaultWhatsAppReminderMessage;
    const insertContent = (content: string) => {
        const editor = editorRef.current;
        if (!editor) return;
        const start = editor.selectionStart;
        const end = editor.selectionEnd;
        onChange(field, value.slice(0, start) + content + value.slice(end));
        requestAnimationFrame(() => {
            if (editorRef.current !== editor) return;
            editor.focus();
            editor.setSelectionRange(start + content.length, start + content.length);
        });
    };

    return (
        <div className="whatsapp-template-content">
            <div className="whatsapp-message-mode" role="group" aria-label="Message type">
                <button type="button" className={invite ? 'active' : ''} aria-pressed={invite} onClick={() => setField('inviteMessage')}>Invitation</button>
                <button type="button" className={!invite ? 'active' : ''} aria-pressed={!invite} onClick={() => setField('reminderMessage')}>Reminder</button>
            </div>
            <div className="whatsapp-message-layout">
                <div className="whatsapp-message-composer">
                    <label className="dashboard-field">
                        <span>{invite ? 'Invitation message' : 'Reminder message'}</span>
                        <textarea key={field} ref={editorRef} value={value} rows={8}
                            placeholder="Leave blank to use the default message"
                            onChange={event => onChange(field, event.target.value)} />
                    </label>
                    <div className="whatsapp-message-tools">
                        <div>
                            <span className="whatsapp-message-tools-label">Insert a detail</span>
                            <div className="whatsapp-message-chip-row">
                                {whatsAppInviteVariables.map(({ token, label }) => (
                                    <button key={token} type="button" className="whatsapp-message-chip"
                                        onClick={() => insertContent(token)}>{label}</button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <span className="whatsapp-message-tools-label">Insert emoji</span>
                            <div className="whatsapp-message-chip-row">
                                {whatsAppInviteEmojis.map(emoji => (
                                    <button key={emoji} type="button" className="whatsapp-emoji-button"
                                        aria-label={`Insert ${emoji}`} onClick={() => insertContent(emoji)}>{emoji}</button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <button type="button" className="dashboard-primary-btn secondary whatsapp-reset-button" disabled={value === defaultMessage}
                        onClick={() => onChange(field, defaultMessage)}>Restore default {invite ? 'invitation' : 'reminder'}</button>
                </div>
                <div className="whatsapp-message-preview" aria-label="WhatsApp message preview">
                    <span>{invite ? 'Invitation preview' : 'Reminder preview'}</span>
                    <div className="whatsapp-message-bubble">
                        {formatWhatsAppSharingMessage(value, invite ? 'invitation' : 'reminder', previewValues)}
                    </div>
                </div>
            </div>
        </div>
    );
}
