'use client';

import React, { useState, useEffect } from 'react';

const STORAGE_KEY = 'outreach_staging_leads_v1';
const VERIFICATION_OPTIONS = ['Valid', 'Risky', 'Invalid', 'Unverified'];

export default function LeadsManagerPage() {
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [email, setEmail] = useState('');
  const [verification, setVerification] = useState('Valid');

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setLeads(JSON.parse(saved));
      } catch {
        setLeads([]);
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(leads));
  }, [leads]);

  const handleAddLead = (e) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    const newLead = {
      id: crypto.randomUUID(),
      name: name.trim(),
      business: business.trim(),
      email: email.trim().toLowerCase(),
      verification,
    };

    setLeads((prev) => [newLead, ...prev]);
    setName('');
    setBusiness('');
    setEmail('');
    setVerification('Valid');
  };

  const handleBulkImport = () => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const imported = lines.map((line) => {
      const [rawName = '', rawBiz = '', rawEmail = '', rawVer = 'Unverified'] = line
        .split(',')
        .map((s) => s.trim());

      const matchedStatus =
        VERIFICATION_OPTIONS.find((s) => s.toLowerCase() === rawVer.toLowerCase()) || 'Unverified';

      return {
        id: crypto.randomUUID(),
        name: rawName,
        business: rawBiz,
        email: rawEmail.toLowerCase(),
        verification: matchedStatus,
      };
    });

    setLeads((prev) => [...imported, ...prev]);
    setBulkText('');
    setShowBulkModal(false);
  };

  const startEdit = (lead) => {
    setEditingId(lead.id);
    setEditDraft({ ...lead });
  };

  const saveEdit = () => {
    if (!editDraft) return;
    setLeads((prev) => prev.map((l) => (l.id === editDraft.id ? editDraft : l)));
    setEditingId(null);
    setEditDraft(null);
  };

  const handleDelete = (id) => {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  };

  const handleSyncToSheets = async () => {
    if (leads.length === 0) return;
    setIsSyncing(true);
    setSyncMessage(null);

    try {
      const res = await fetch('/api/sheets/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');

      setSyncMessage({
        type: 'ok',
        text: `Synced ${data.updatedRows} leads to Google Sheets.`,
      });
    } catch (err) {
      setSyncMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error syncing leads.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const filteredLeads = leads.filter((l) => {
    const matchesSearch =
      l.name.toLowerCase().includes(search.toLowerCase()) ||
      l.business.toLowerCase().includes(search.toLowerCase()) ||
      l.email.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = filterStatus === 'ALL' || l.verification === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const badgeColor = (status) => {
    switch (status) {
      case 'Valid':
        return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'Risky':
        return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
      case 'Invalid':
        return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
      default:
        return 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30';
    }
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-6 md:p-10">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-800 pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Lead Staging &amp; Sheets Sync</h1>
            <p className="text-sm text-zinc-400">
              Manage leads locally ({leads.length} staged) before pushing to Google Sheets.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowBulkModal(true)}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 transition"
            >
              Bulk Paste CSV
            </button>
            <button
              onClick={handleSyncToSheets}
              disabled={isSyncing || leads.length === 0}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white transition"
            >
              {isSyncing ? 'Syncing...' : `Push ${leads.length} to Google Sheets`}
            </button>
          </div>
        </div>

        {syncMessage && (
          <div
            className={`p-3 rounded-lg text-sm border ${
              syncMessage.type === 'ok'
                ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                : 'bg-rose-950/60 border-rose-700 text-rose-300'
            }`}
          >
            {syncMessage.text}
          </div>
        )}

        <form
          onSubmit={handleAddLead}
          className="grid grid-cols-1 md:grid-cols-5 gap-3 bg-zinc-900/70 p-4 rounded-xl border border-zinc-800"
        >
          <input
            type="text"
            placeholder="Full Name *"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-orange-500"
          />
          <input
            type="text"
            placeholder="Business Name"
            value={business}
            onChange={(e) => setBusiness(e.target.value)}
            className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-orange-500"
          />
          <input
            type="email"
            placeholder="Email Address *"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-orange-500"
          />
          <select
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-orange-500"
          >
            {VERIFICATION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 font-medium text-sm hover:bg-white transition"
          >
            + Add Lead
          </button>
        </form>

        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <input
            type="text"
            placeholder="Search by name, business, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-80 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-sm focus:outline-none focus:border-orange-500"
          />
          <div className="flex items-center gap-2 flex-wrap">
            {['ALL', ...VERIFICATION_OPTIONS].map((status) => (
              <button
                key={status}
                onClick={() => setFilterStatus(status)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                  filterStatus === status
                    ? 'bg-orange-600/20 border-orange-500 text-orange-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Business</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Verification</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-zinc-500">
                    No leads found. Add one above or use Bulk Paste CSV.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => {
                  const isEditing = editingId === lead.id && editDraft;
                  return (
                    <tr key={lead.id} className="hover:bg-zinc-900/60">
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            value={editDraft.name}
                            onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                            className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded"
                          />
                        ) : (
                          lead.name
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-300">
                        {isEditing ? (
                          <input
                            value={editDraft.business}
                            onChange={(e) => setEditDraft({ ...editDraft, business: e.target.value })}
                            className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded"
                          />
                        ) : (
                          lead.business || '—'
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-300">
                        {isEditing ? (
                          <input
                            value={editDraft.email}
                            onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                            className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded"
                          />
                        ) : (
                          lead.email
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <select
                            value={editDraft.verification}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                verification: e.target.value,
                              })
                            }
                            className="px-2 py-1 bg-zinc-950 border border-zinc-700 rounded text-xs"
                          >
                            {VERIFICATION_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-xs border ${badgeColor(
                              lead.verification
                            )}`}
                          >
                            {lead.verification}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        {isEditing ? (
                          <>
                            <button
                              onClick={saveEdit}
                              className="text-xs px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-500"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="text-xs px-2.5 py-1 rounded bg-zinc-800 text-zinc-300"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => startEdit(lead)}
                              className="text-xs px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handleDelete(lead.id)}
                              className="text-xs px-2.5 py-1 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-300"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {showBulkModal && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 space-y-4">
              <h2 className="text-lg font-semibold">Bulk Paste Leads (CSV Format)</h2>
              <p className="text-xs text-zinc-400">
                One lead per line: <code>Name, Business, Email, Verification</code>
              </p>
              <textarea
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`John Doe, Acme Roofing, john@acmeroofing.com, Valid\nSarah Lee, Peak Solar, sarah@peaksolar.io, Risky`}
                className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono focus:outline-none focus:border-orange-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowBulkModal(false)}
                  className="px-4 py-2 text-xs rounded-lg bg-zinc-800 text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  onClick={handleBulkImport}
                  className="px-4 py-2 text-xs rounded-lg bg-orange-600 text-white font-medium hover:bg-orange-500"
                >
                  Import Leads
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}