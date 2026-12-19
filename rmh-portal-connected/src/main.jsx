import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase, isConfigured } from './supabase';
import {
  LayoutDashboard, CalendarDays, LogOut, Plus, Search, Check, X,
  MessageSquare, Upload, RefreshCw, ArrowLeft, FileText, ExternalLink
} from 'lucide-react';
import './style.css';

const stages = ['Idea', 'Editing', 'Review', 'Completed', 'Scheduled', 'Live'];

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('Board');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: '', content_type: 'Reel', platform: 'Instagram',
    priority: 'Medium', stage: 'Idea', due_date: '', brief: ''
  });

  const role = profile?.role;

  async function load() {
    if (!supabase || !session?.user) return;
    setLoading(true);
    setError('');

    // Existing records in retired workflow stages are moved to Editing.
    const { error: moveError } = await supabase
      .from('content_items')
      .update({ stage: 'Editing' })
      .in('stage', ['Scripting', 'Shooting']);
    if (moveError) setError(`Could not move older items to Editing: ${moveError.message}`);

    const [profileResult, itemsResult, filesResult] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', session.user.id).single(),
      supabase.from('content_items').select('*').order('created_at', { ascending: false }),
      supabase.from('content_files').select('id, content_id, file_name, storage_path, created_at').order('created_at', { ascending: false })
    ]);

    if (profileResult.error) setError('Profile not found. Ask the portal admin to add your user to public.profiles.');
    else setProfile(profileResult.data);

    if (itemsResult.error) setError(itemsResult.error.message);
    else setItems(itemsResult.data || []);

    if (filesResult.error) {
      // The board remains usable even if file metadata is not readable.
      setFiles([]);
    } else setFiles(filesResult.data || []);

    setLoading(false);
  }

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session) load();
    else { setProfile(null); setItems([]); setFiles([]); setLoading(false); }
  }, [session]);

  useEffect(() => {
    if (!session || !supabase) return;
    const channel = supabase.channel('rmh-live-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'content_items' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'content_files' }, () => load())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [session]);

  async function signIn(event) {
    event.preventDefault();
    setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) setError(signInError.message);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setSession(null);
  }

  async function createItem(event) {
    event.preventDefault();
    setError('');
    const { error: insertError } = await supabase.from('content_items').insert({
      ...form, due_date: form.due_date || null, created_by: session.user.id
    });
    if (insertError) { setError(insertError.message); return; }
    setNotice('Content added successfully.');
    setShowCreate(false);
    setForm({ title: '', content_type: 'Reel', platform: 'Instagram', priority: 'Medium', stage: 'Idea', due_date: '', brief: '' });
    await load();
  }

  async function updateStage(item, stage) {
    setError('');
    const { error: updateError } = await supabase.from('content_items').update({ stage }).eq('id', item.id);
    if (updateError) setError(updateError.message);
    else await load();
  }

  async function decide(item, approval) {
    setError('');
    const { error: updateError } = await supabase.from('content_items')
      .update({ approval, client_feedback: feedback }).eq('id', item.id);
    if (updateError) { setError(updateError.message); return; }
    const { error: logError } = await supabase.from('activity_log').insert({
      content_id: item.id, actor_id: session.user.id, event_type: 'client_decision',
      message: `${approval}${feedback ? ': ' + feedback : ''}`
    });
    if (logError) setError(`Decision saved, but activity log could not be written: ${logError.message}`);
    else setNotice('Your decision was submitted.');
    setFeedback('');
    setSelected(null);
    await load();
  }

  async function uploadFile(item, file) {
    if (!file) return;
    setError('');
    const path = `${item.id}/${Date.now()}-${file.name}`;
    const { error: uploadError } = await supabase.storage.from('rmh-content').upload(path, file);
    if (uploadError) { setError(uploadError.message); return; }
    const { error: metadataError } = await supabase.from('content_files').insert({
      content_id: item.id, storage_path: path, file_name: file.name, uploaded_by: session.user.id
    });
    if (metadataError) setError(metadataError.message);
    else { setNotice('File uploaded successfully.'); await load(); }
  }

  const filtered = useMemo(() => items.filter(item =>
    `${item.title} ${item.code || ''} ${item.brief || ''}`.toLowerCase().includes(query.toLowerCase())
  ), [items, query]);

  function filesFor(item) {
    return files.filter(file => file.content_id === item.id);
  }

  if (!isConfigured) return (
    <div className="setup">
      <div className="brand">RMH <span>CONTENT PORTAL</span></div>
      <h1>Connect your Supabase project</h1>
      <p>Create <code>.env.local</code> in the project root and add the project values.</p>
      <pre>VITE_SUPABASE_URL=your_project_url{"\n"}VITE_SUPABASE_ANON_KEY=your_publishable_key</pre>
      <p>Never use a service-role or secret key in frontend code.</p>
    </div>
  );

  if (!session) return (
    <main className="login">
      <div className="brand">RMH <span>CONTENT PORTAL</span></div>
      <section className="loginbox">
        <p className="eyebrow">WORKSPACE ACCESS</p>
        <h1>Welcome back.</h1>
        <p className="muted">Sign in to your Remodel My Home content workspace.</p>
        <form onSubmit={signIn}>
          <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
          <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
          <button className="primary" type="submit">Sign in</button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>
    </main>
  );

  return (
    <div className="app">
      <aside>
        <div className="brand">RMH <span>CONTENT PORTAL</span></div>
        <nav>
          <button className={tab === 'Board' ? 'active' : ''} onClick={() => { setTab('Board'); setSelected(null); }}><LayoutDashboard size={17} /> Content board</button>
          <button className={tab === 'Calendar' ? 'active' : ''} onClick={() => { setTab('Calendar'); setSelected(null); }}><CalendarDays size={17} /> Calendar</button>
        </nav>
        <div className="sidebottom">
          <div className="avatar">{profile?.display_name?.[0] || 'R'}</div>
          <div className="profile-copy"><b>{profile?.display_name || session.user.email}</b><small>{role || 'Member'}</small></div>
          <button className="iconbtn" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main">
        <header>
          <div><p className="eyebrow">REMODEL MY HOME / WORKSPACE</p><h1>{tab === 'Board' ? 'Content board' : 'Publishing calendar'}</h1></div>
          <div className="header-actions">
            <span className="role">{role || 'Member'}</span>
            <button className="iconbtn" onClick={load} aria-label="Refresh content" title="Refresh"><RefreshCw size={17} /></button>
          </div>
        </header>

        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert">{notice}</div>}

        {!selected && <>
          <div className="stats">
            <div><small>Total content</small><strong>{items.length}</strong></div>
            <div><small>In production</small><strong>{items.filter(item => !['Idea', 'Completed', 'Scheduled', 'Live'].includes(item.stage)).length}</strong></div>
            <div><small>Awaiting approval</small><strong>{items.filter(item => item.stage === 'Review' && item.approval === 'Pending').length}</strong></div>
            <div><small>Completed</small><strong>{items.filter(item => item.stage === 'Completed' || item.stage === 'Live').length}</strong></div>
          </div>
          <div className="toolbar">
            <div className="search"><Search size={16} /><input placeholder="Search content..." value={query} onChange={e => setQuery(e.target.value)} /></div>
            <span>{filtered.length} items</span>
          </div>
        </>}

        {loading ? <div className="panel">Loading your content...</div> : selected ? (
          <section className="detail-page">
            <button className="back-button" onClick={() => setSelected(null)}><ArrowLeft size={17} /> Back to board</button>
            <div className="detail-heading">
              <div><p className="eyebrow">{selected.content_type} {selected.code ? `/ ${selected.code}` : ''}</p><h1>{selected.title}</h1></div>
              <span className={`status-pill stage-${selected.stage.toLowerCase()}`}>{selected.stage}</span>
            </div>
            <div className="detail-grid">
              <div className="detail-main panel">
                <h2>Content details</h2>
                <div className="detail-fields">
                  <div><small>File name</small><b>{filesFor(selected).length ? filesFor(selected)[0].file_name : 'No file uploaded yet'}</b></div>
                  <div><small>Content type</small><b>{selected.content_type}</b></div>
                  <div><small>Platform</small><b>{selected.platform}</b></div>
                  <div><small>Priority</small><b>{selected.priority}</b></div>
                  <div><small>Due date</small><b>{selected.due_date || 'Not set'}</b></div>
                  <div><small>Approval</small><b>{selected.approval || 'Pending'}</b></div>
                </div>
                <div className="detail-section"><h3>Brief / Notes</h3><p>{selected.brief || 'No brief provided.'}</p></div>
                {selected.reference_url && <div className="detail-section"><h3>Reference</h3><a href={selected.reference_url} target="_blank" rel="noreferrer">Open reference <ExternalLink size={14} /></a></div>}
                {selected.client_feedback && <div className="detail-section"><h3>Client feedback</h3><p>{selected.client_feedback}</p></div>}
                <div className="detail-section">
                  <h3>Uploaded files</h3>
                  {filesFor(selected).length ? filesFor(selected).map(file => <div className="file-row" key={file.id}><FileText size={17} /><span>{file.file_name}</span></div>) : <p className="muted">No files uploaded yet.</p>}
                  {role !== 'client' && <label className="upload"><Upload size={16} /> Upload draft or final file<input type="file" onChange={e => uploadFile(selected, e.target.files?.[0])} /></label>}
                </div>
              </div>
              <div className="detail-side panel">
                <h2>Workflow</h2>
                <span className={`status-pill stage-${selected.stage.toLowerCase()}`}>{selected.stage}</span>
                {role !== 'client' && <label>Move to stage<select value={selected.stage} onChange={e => { updateStage(selected, e.target.value); setSelected({ ...selected, stage: e.target.value }); }}>{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label>}
                <p className="muted">Approval status</p><span className={`approval ${(selected.approval || '').toLowerCase().replaceAll(' ', '-')}`}>{selected.approval || 'Pending'}</span>
                {role === 'client' && ['Review', 'Completed'].includes(selected.stage) && <>
                  <label className="feedback-label">Feedback<textarea value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="Tell the team what works or needs changing." /></label>
                  <div className="decision">
                    <button className="primary" onClick={() => decide(selected, 'Approved')}><Check size={16} /> Approve</button>
                    <button className="secondary" onClick={() => decide(selected, 'Changes Requested')}><MessageSquare size={16} /> Request changes</button>
                    <button className="danger" onClick={() => decide(selected, 'Rejected')}><X size={16} /> Reject</button>
                  </div>
                </>}
              </div>
            </div>
          </section>
        ) : tab === 'Board' ? (
          <div className="board">
            {stages.map(stage => {
              const stageItems = filtered.filter(item => item.stage === stage);
              return <section className="column" key={stage}>
                <div className="colhead"><b>{stage}</b><span>{stageItems.length}</span></div>
                {stageItems.map(item => {
                  const attached = filesFor(item);
                  return <article className="item" key={item.id}>
                    <div className="itemtop"><span className="type">{item.content_type}</span><span className={`priority ${(item.priority || 'medium').toLowerCase()}`}>{item.priority}</span></div>
                    <h3>{item.title}</h3>
                    <div className="file-name"><FileText size={13} />{attached.length ? attached[0].file_name : 'No file attached'}</div>
                    <div className="item-status-line"><span className={`status-pill stage-${item.stage.toLowerCase()}`}>{item.stage}</span><span className={`approval ${(item.approval || '').toLowerCase().replaceAll(' ', '-')}`}>{item.approval || 'Pending'}</span></div>
                    {item.due_date && <small className="due-label">Due {item.due_date}</small>}
                    <div className="itemfoot"><button className="details-button" onClick={() => { setSelected(item); setFeedback(item.client_feedback || ''); }}>View details <ArrowLeft size={14} /></button></div>
                    {role !== 'client' && <select aria-label={`Change stage for ${item.title}`} value={item.stage} onChange={e => updateStage(item, e.target.value)}>{stages.map(option => <option key={option}>{option}</option>)}</select>}
                  </article>;
                })}
              </section>;
            })}
          </div>
        ) : (
          <div className="panel"><h2>Upcoming content</h2>
            {filtered.filter(item => item.due_date || item.scheduled_for)
              .sort((a, b) => (a.due_date || a.scheduled_for || '').localeCompare(b.due_date || b.scheduled_for || ''))
              .map(item => <p key={item.id}><b>{item.due_date || new Date(item.scheduled_for).toLocaleDateString()}</b>{' — '}{item.title} <span className="muted">({item.stage})</span></p>)}
            {!filtered.some(item => item.due_date || item.scheduled_for) && <p className="muted">No dated content yet. Add a due date or schedule a post to see it here.</p>}
          </div>
        )}
      </main>

      {role !== 'client' && <button className="floating-create" onClick={() => setShowCreate(true)} aria-label="Create new content"><Plus size={21} /><span>New Content</span></button>}

      {showCreate && <div className="modalback" onClick={() => setShowCreate(false)}>
        <section className="modal create-modal" onClick={e => e.stopPropagation()}>
          <button className="close" onClick={() => setShowCreate(false)} aria-label="Close"><X /></button>
          <p className="eyebrow">REMODEL MY HOME</p><h2>Create new content</h2><p className="muted">Add a new item to your content workspace.</p>
          <form className="create-popup" onSubmit={createItem}>
            <label>Content title<input placeholder="Enter content title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required /></label>
            <div className="form-row">
              <label>Content type<select value={form.content_type} onChange={e => setForm({ ...form, content_type: e.target.value })}><option>Reel</option><option>Static Post</option><option>Carousel</option><option>Story</option><option>Ad</option><option>Long-form Video</option></select></label>
              <label>Platform<select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })}><option>Instagram</option><option>Facebook</option><option>Pinterest</option><option>TikTok</option><option>YouTube</option><option>Multiple</option></select></label>
            </div>
            <div className="form-row">
              <label>Priority<select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}><option>High</option><option>Medium</option><option>Low</option></select></label>
              <label>Starting stage<select value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })}>{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label>
            </div>
            <label>Due date<input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></label>
            <label>Brief / Notes<textarea placeholder="Add instructions or references..." value={form.brief} onChange={e => setForm({ ...form, brief: e.target.value })} /></label>
            <div className="form-actions"><button type="button" className="secondary" onClick={() => setShowCreate(false)}>Cancel</button><button className="primary" type="submit"><Plus size={16} /> Create content</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
