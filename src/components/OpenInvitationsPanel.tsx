import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CheckCircle2,
  Copy,
  Link2,
  Plus,
} from 'lucide-react';
import type { WeddingEvent } from '../data/sampleWeddingData';
import {
  deleteSupabaseOpenInvitation,
  loadSupabaseOpenInvitations,
  regenerateSupabaseOpenInvitationCode,
  saveSupabaseOpenInvitation,
  type OpenInvitation,
  type OpenInvitationDraft,
} from '../lib/supabaseWeddingData';
import './OpenInvitationsPanel.css';

interface OpenInvitationsPanelProps {
  weddingId?: string;
  weddingSlug: string;
  sharingIssue?: string;
  events: WeddingEvent[];
  dataClient?: SupabaseClient;
}

const emptyDraft = (): OpenInvitationDraft => ({
  label: '',
  category: '',
  isActive: true,
  maxPartySize: 20,
  showInviteeCount: true,
  mealPreferenceEnabled: true,
  expiresAt: null,
  eventIds: [],
});

const toDateTimeLocal = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date.getTime() - (date.getTimezoneOffset() * 60_000));
  return localDate.toISOString().slice(0, 16);
};

const toIsoDate = (value: string) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const getInvitationStatus = (invitation: OpenInvitation) => {
  if (!invitation.isActive) return 'Paused';
  if (invitation.expiresAt && new Date(invitation.expiresAt).getTime() <= Date.now()) return 'Expired';
  return 'Active';
};

export default function OpenInvitationsPanel({
  weddingId,
  weddingSlug,
  sharingIssue = '',
  events,
  dataClient,
}: OpenInvitationsPanelProps) {
  const [invitations, setInvitations] = useState<OpenInvitation[]>([]);
  const [draft, setDraft] = useState<OpenInvitationDraft | null>(null);
  const [useExpiry, setUseExpiry] = useState(false);
  const [isLoading, setIsLoading] = useState(Boolean(weddingId));
  const [isSaving, setIsSaving] = useState(false);
  const [busyInvitationId, setBusyInvitationId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const invitationById = useMemo(
    () => new Map(invitations.map((invitation) => [invitation.id, invitation])),
    [invitations]
  );

  const refreshInvitations = useCallback(async () => {
    if (!weddingId) {
      setInvitations([]);
      setIsLoading(false);
      return false;
    }

    setIsLoading(true);
    const result = await loadSupabaseOpenInvitations(weddingId, { client: dataClient });
    setIsLoading(false);
    if (result.error) {
      setError(result.error);
      return false;
    }

    setInvitations(result.invitations);
    setError('');
    return true;
  }, [dataClient, weddingId]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      void refreshInvitations();
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [refreshInvitations]);

  const startCreate = () => {
    setDraft(emptyDraft());
    setUseExpiry(false);
    setError('');
    setNotice('');
  };

  const startEdit = (invitation: OpenInvitation) => {
    setDraft({
      id: invitation.id,
      label: invitation.label,
      category: invitation.category,
      isActive: invitation.isActive,
      maxPartySize: invitation.maxPartySize,
      showInviteeCount: invitation.showInviteeCount,
      mealPreferenceEnabled: invitation.mealPreferenceEnabled,
      expiresAt: invitation.expiresAt,
      eventIds: [...invitation.eventIds],
    });
    setUseExpiry(Boolean(invitation.expiresAt));
    setError('');
    setNotice('');
  };

  const toggleEvent = (eventId: string) => {
    setDraft((current) => {
      if (!current) return current;
      const eventIds = current.eventIds.includes(eventId)
        ? current.eventIds.filter((id) => id !== eventId)
        : [...current.eventIds, eventId];
      return { ...current, eventIds };
    });
  };

  const saveDraft = async () => {
    if (!weddingId || !draft) return;
    if (!draft.label.trim()) {
      setError('Enter a name for this link.');
      return;
    }
    if (draft.eventIds.length === 0) {
      setError('Choose at least one event.');
      return;
    }
    if (useExpiry && !draft.expiresAt) {
      setError('Choose an expiry date and time.');
      return;
    }

    setIsSaving(true);
    setError('');
    setNotice('');
    const result = await saveSupabaseOpenInvitation(weddingId, {
      ...draft,
      expiresAt: useExpiry ? draft.expiresAt : null,
    }, { client: dataClient });
    setIsSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }

    const refreshed = await refreshInvitations();
    if (refreshed) {
      setDraft(null);
      setNotice(draft.id ? 'Group link saved.' : sharingIssue ? 'Group link created. You can share it once your website is live.' : 'Group link created. Select Copy link to share it.');
    }
  };

  const updateStatus = async (invitation: OpenInvitation) => {
    if (!weddingId) return;
    setBusyInvitationId(invitation.id);
    setError('');
    setNotice('');
    const result = await saveSupabaseOpenInvitation(weddingId, {
      id: invitation.id,
      label: invitation.label,
      category: invitation.category,
      isActive: !invitation.isActive,
      maxPartySize: invitation.maxPartySize,
      showInviteeCount: invitation.showInviteeCount,
      mealPreferenceEnabled: invitation.mealPreferenceEnabled,
      expiresAt: invitation.expiresAt,
      eventIds: invitation.eventIds,
    }, { client: dataClient });
    setBusyInvitationId('');
    if (result.error) {
      setError(result.error);
      return;
    }
    await refreshInvitations();
    setNotice(invitation.isActive ? 'Group invitation paused.' : 'Group invitation activated.');
  };

  const regenerateCode = async (invitation: OpenInvitation) => {
    if (!weddingId) return;
    const confirmed = window.confirm('Create a new link? The current group invitation link will stop working immediately.');
    if (!confirmed) return;

    setBusyInvitationId(invitation.id);
    setError('');
    setNotice('');
    const result = await regenerateSupabaseOpenInvitationCode(weddingId, invitation.id, { client: dataClient });
    setBusyInvitationId('');
    if (result.error) {
      setError(result.error);
      return;
    }
    await refreshInvitations();
    setNotice('A new group invitation link was created.');
  };

  const removeInvitation = async (invitation: OpenInvitation) => {
    if (!weddingId) return;
    const confirmed = window.confirm('Delete this group invitation? Submitted guests and their RSVP responses will be kept.');
    if (!confirmed) return;

    setBusyInvitationId(invitation.id);
    setError('');
    setNotice('');
    const result = await deleteSupabaseOpenInvitation(weddingId, invitation.id, { client: dataClient });
    setBusyInvitationId('');
    if (result.error) {
      setError(result.error);
      return;
    }
    if (draft?.id === invitation.id) setDraft(null);
    await refreshInvitations();
    setNotice('Group invitation deleted. Existing guest and RSVP records were kept.');
  };

  const copyLink = async (invitation: OpenInvitation) => {
    if (sharingIssue || getInvitationStatus(invitation) !== 'Active') return;
    const url = `${window.location.origin}/${weddingSlug}/open/${invitation.inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Group invitation link copied.');
      setError('');
    } catch {
      setError('Could not copy the link. Select and copy it manually.');
    }
  };

  if (!weddingId) {
    return (
      <div className="open-invitations-empty">
        <Link2 size={22} aria-hidden="true" />
        <p>Save your wedding before creating a group link.</p>
      </div>
    );
  }

  return (
    <div className="open-invitations">
      <div className="open-invitations-intro">
        <div>
          <h3>One invitation link for a group</h3>
          <p>Share the same link in a group chat. As people RSVP, they’re added to your guest list.</p>
          {sharingIssue && <p role="status">{sharingIssue}</p>}
          {events.length === 0 && <p>Add an event in Website before creating a group link.</p>}
        </div>
        {!draft && (
          <button className="dashboard-primary-btn" type="button" onClick={startCreate} disabled={events.length === 0}>
            <Plus size={18} aria-hidden="true" />
            Create group link
          </button>
        )}
      </div>

      {notice && <div className="open-invitations-notice" role="status"><CheckCircle2 size={18} aria-hidden="true" />{notice}</div>}
      {error && <div className="open-invitations-error" role="alert">{error}</div>}

      {draft && (
        <section className="open-invitation-editor" aria-label={draft.id ? 'Edit group invitation' : 'Create group invitation'}>
          <h3>{draft.id ? `Edit ${invitationById.get(draft.id)?.label ?? 'group link'}` : 'New group link'}</h3>

          <div className="open-invitation-form-grid">
            <label className="dashboard-field">
              <span>Link name</span>
              <input value={draft.label} maxLength={80} placeholder="Friends group" onChange={(event) => setDraft({ ...draft, label: event.target.value })} />
              <small>For your reference, like “College friends”.</small>
            </label>
          </div>

          <fieldset className="open-invitation-event-fieldset">
            <legend>Which events can guests attend?</legend>
            <div className="open-invitation-event-grid">
              {events.map((event) => (
                <label key={event.id}>
                  <input type="checkbox" checked={draft.eventIds.includes(event.id)} onChange={() => toggleEvent(event.id)} />
                  <span>{event.eventName || 'Untitled event'}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="open-invitation-party">
            <label className={`open-invitation-toggle${draft.showInviteeCount ? ' is-enabled' : ''}`}>
              <span><strong>Let guests RSVP for a group</strong><small>Turn this off to allow one person per reply.</small></span>
              <input type="checkbox" role="switch" checked={draft.showInviteeCount} onChange={(event) => setDraft({ ...draft, showInviteeCount: event.target.checked })} />
            </label>
            {draft.showInviteeCount && (
              <label className="dashboard-field">
                <span>Maximum people per reply</span>
                <select value={draft.maxPartySize} onChange={(event) => setDraft({ ...draft, maxPartySize: Number(event.target.value) })}>
                  {Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                </select>
                <small>Applies to each RSVP from this link.</small>
              </label>
            )}
          </div>
          <details className="open-invitation-options">
            <summary>Optional settings</summary>
            <div className="open-invitation-rules">
              <label className="dashboard-field">
                <span>Guest category</span>
                <input value={draft.category} maxLength={80} placeholder="Friends" onChange={(event) => setDraft({ ...draft, category: event.target.value })} />
                <small>Guests who use this link are added to this category.</small>
              </label>
              <label className={`open-invitation-toggle${draft.mealPreferenceEnabled ? ' is-enabled' : ''}`}>
                <span><strong>Ask for meal preferences</strong></span>
                <input type="checkbox" role="switch" checked={draft.mealPreferenceEnabled} onChange={(event) => setDraft({ ...draft, mealPreferenceEnabled: event.target.checked })} />
              </label>
              <label className={`open-invitation-toggle${useExpiry ? ' is-enabled' : ''}`}>
                <span><strong>Add an expiry date</strong><small>The link stops accepting responses after this time.</small></span>
                <input type="checkbox" role="switch" checked={useExpiry} onChange={(event) => setUseExpiry(event.target.checked)} />
              </label>
              {useExpiry && (
                <label className="dashboard-field open-invitation-rule-input">
                  <span>Expires at</span>
                  <input type="datetime-local" value={toDateTimeLocal(draft.expiresAt)} onChange={(event) => setDraft({ ...draft, expiresAt: toIsoDate(event.target.value) })} />
                </label>
              )}
            </div>
          </details>

          <div className="open-invitation-editor-actions">
            <button className="dashboard-primary-btn" type="button" disabled={isSaving} onClick={() => void saveDraft()}>{isSaving ? 'Saving...' : draft.id ? 'Save link' : 'Create link'}</button>
            <button className="dashboard-primary-btn secondary" type="button" disabled={isSaving} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </section>
      )}

      {isLoading && <p className="open-invitations-loading" role="status">Loading group links…</p>}
      {!isLoading && invitations.length === 0 && !draft && (
        <div className="open-invitations-empty">
          <Link2 size={24} aria-hidden="true" />
          <h3>No group links yet</h3>
        </div>
      )}

      {!isLoading && invitations.length > 0 && (
        <div className="open-invitation-list">
          {invitations.map((invitation) => {
            const status = getInvitationStatus(invitation);
            const eventNames = invitation.eventIds.map((eventId) => events.find((event) => event.id === eventId)?.eventName).filter(Boolean).join(', ');
            const busy = busyInvitationId === invitation.id;
            return (
              <article className="open-invitation-row" key={invitation.id}>
                <div className="open-invitation-row-heading">
                  <div>
                    <span className={`open-invitation-status status-${status.toLowerCase()}`}>{status}</span>
                    <h3>{invitation.label}</h3>
                    <p>{eventNames || 'No events selected'}</p>
                  </div>
                </div>
                <p className="open-invitation-response-count">
                  {invitation.responseCount} {invitation.responseCount === 1 ? 'guest entry' : 'guest entries'} · {invitation.registeredPeople} people registered
                </p>
                <div className="open-invitation-row-actions">
                  <button type="button" disabled={Boolean(sharingIssue) || status !== 'Active'} title={sharingIssue || (status !== 'Active' ? 'Activate this link before sharing.' : undefined)} onClick={() => void copyLink(invitation)}><Copy size={16} aria-hidden="true" />Copy link</button>
                  <button type="button" disabled={busy} onClick={() => startEdit(invitation)}>Edit link</button>
                  <details className="guest-action-menu">
                    <summary aria-label={'Actions for ' + invitation.label}>More</summary>
                    <div>
                      <button type="button" disabled={busy} onClick={() => void updateStatus(invitation)}>{invitation.isActive ? 'Pause link' : 'Activate link'}</button>
                      <button type="button" disabled={busy} onClick={() => void regenerateCode(invitation)}>Replace link</button>
                      <button type="button" className="danger" disabled={busy} onClick={() => void removeInvitation(invitation)}>Delete</button>
                    </div>
                  </details>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
