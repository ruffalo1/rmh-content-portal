import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase, isConfigured } from './supabase';
import {
  LayoutDashboard, CalendarDays, LogOut, Plus, Search, Check, X,
  MessageSquare, RefreshCw, ArrowLeft, ExternalLink, ChevronLeft,
  ChevronRight, GripVertical, Users, Link2, Layers3, Clapperboard, Lightbulb,
  PencilRuler, MessageCircle, CheckCircle2, CalendarCheck, Radio, Sparkles,
  Activity, Clock3, Bell, ClipboardList, CheckCheck, ChevronDown, Trash2, Archive, RotateCcw
} from 'lucide-react';
import './style.css';

const stages = ['Idea', 'Editing', 'Review', 'Completed', 'Scheduled', 'Live'];
const stageIcons = { Idea: Lightbulb, Editing: PencilRuler, Review: MessageCircle, Completed: CheckCircle2, Scheduled: CalendarCheck, Live: Radio };
const monthLabel = (value) => {
  if (!value) return 'December 2026';
  const [year, month] = value.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
const firstOfMonth = (value) => `${value}-01`;
const itemDay = (item) => item.stage === 'Live' && item.posted_at ? item.posted_at.slice(0, 10) : (item.scheduled_for ? item.scheduled_for.slice(0, 10) : item.due_date || null);

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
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
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [draggedId, setDraggedId] = useState(null);
  const [archiveView, setArchiveView] = useState(false);
  const [onlineMembers, setOnlineMembers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [editBoardMonth, setEditBoardMonth] = useState('2026-12');
  const [editDriveUrl, setEditDriveUrl] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editingDetails, setEditingDetails] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBrief, setEditBrief] = useState('');
  const [editContentType, setEditContentType] = useState('Reel');
  const [editPlatform, setEditPlatform] = useState('Instagram');
  const [editPriority, setEditPriority] = useState('Medium');
  const [form, setForm] = useState({
    title: '', content_type: 'Reel', platform: 'Instagram', priority: 'Medium',
    stage: 'Idea', due_date: '', board_month: '2026-12', drive_url: '', brief: ''
  });

  const role = (profile?.role || '').toLowerCase();

  async function load() {
    if (!supabase || !session?.user) return;
    setLoading(true);
    setError('');
    const { error: moveError } = await supabase.from('content_items')
      .update({ stage: 'Editing' }).in('stage', ['Scripting', 'Shooting']);
    if (moveError) setError(`Could not move older items to Editing: ${moveError.message}`);

    const [profileResult, itemsResult, taskResult, notificationResult] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', session.user.id).single(),
      supabase.from('content_items').select('*').order('created_at', { ascending: false }),
      supabase.from('portal_tasks').select('*').order('created_at', { ascending: false }),
      supabase.from('portal_notifications').select('*').order('created_at', { ascending: false }).limit(60)
    ]);
    if (profileResult.error) setError('Profile not found. Ask the portal admin to add your user to public.profiles.');
    else setProfile(profileResult.data);
    if (itemsResult.error) setError(itemsResult.error.message);
    else {
      const freshItems = itemsResult.data || [];
      setItems(freshItems);
      setSelected(current => current ? (freshItems.find(row => row.id === current.id) || current) : current);
    }
    if (taskResult.error) setError(`Tasks are not ready yet. Run the RMH notifications/tasks SQL setup: ${taskResult.error.message}`);
    else setTasks(taskResult.data || []);
    if (notificationResult.error) setError(`Notifications are not ready yet. Run the RMH notifications/tasks SQL setup: ${notificationResult.error.message}`);
    else setNotifications(notificationResult.data || []);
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
    else { setProfile(null); setItems([]); setOnlineMembers([]); setLoading(false); }
  }, [session]);

  useEffect(() => {
    if (!session || !supabase) return;
    const channel = supabase.channel('rmh-live-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'content_items' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'portal_tasks' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'portal_notifications' }, () => load())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [session]);

  useEffect(() => {
    if (!session || !profile || !supabase) return;
    const channel = supabase.channel('rmh-team-presence', { config: { presence: { key: session.user.id } } });
    const sync = () => {
      const state = channel.presenceState();
      const people = Object.values(state).flat().map(member => ({
        user_id: member.user_id, display_name: member.display_name || 'Team member', role: member.role || 'member'
      }));
      const currentUser = { user_id: session.user.id, display_name: profile.display_name || session.user.email, role };
      if (!people.some(person => person.user_id === currentUser.user_id)) people.push(currentUser);
      const unique = [...new Map(people.map(person => [person.user_id, person])).values()];
      setOnlineMembers(unique);
    };
    channel.on('presence', { event: 'sync' }, sync)
      .on('presence', { event: 'join' }, sync)
      .on('presence', { event: 'leave' }, sync)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ user_id: session.user.id, display_name: profile.display_name || session.user.email, role });
          sync();
        }
      });
    return () => { supabase.removeChannel(channel); setOnlineMembers([]); };
  }, [session, profile, role]);

  useEffect(() => {
    if (!selected) return;
    setEditBoardMonth(selected.board_month || '2026-12');
    setEditDriveUrl(selected.drive_url || '');
    setEditDueDate(selected.due_date || '');
    setEditTitle(selected.title || '');
    setEditBrief(selected.brief || '');
    setEditContentType(selected.content_type || 'Reel');
    setEditPlatform(selected.platform || 'Instagram');
    setEditPriority(selected.priority || 'Medium');
    setEditingDetails(false);
  }, [selected]);

  async function signIn(event) {
    event.preventDefault(); setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) setError(signInError.message);
  }
  async function signOut() { await supabase.auth.signOut(); setSession(null); }

  async function notifyUsers(userIds, contentId, title, message, type) {
    if (!userIds?.length) return null;
    const rows = userIds.map(user_id => ({ user_id, content_id: contentId || null, title, message, notification_type: type, created_by: session.user.id }));
    const { error: notifyError } = await supabase.from('portal_notifications').insert(rows);
    if (notifyError) setError(`Saved, but notification could not be sent: ${notifyError.message}`);
    return notifyError || null;
  }

  async function notifyClient(item) {
    if (role !== 'admin' || item.client_notified_at) return;
    setError('');
    const { data: clients, error: peopleError } = await supabase.from('profiles').select('id').eq('role', 'client');
    if (peopleError) { setError(peopleError.message); return; }
    if (!clients?.length) { setError('No client account is set up yet. Add a client profile first.'); return; }
    const taskRows = clients.map(person => ({ assigned_to: person.id, created_by: session.user.id, content_id: item.id, title: `Review: ${item.title}`, description: 'Please review this content and approve it or request changes.', task_type: 'client_review', status: 'open', due_date: item.due_date || null }));
    const { error: taskError } = await supabase.from('portal_tasks').insert(taskRows);
    if (taskError) { setError(taskError.message); return; }
    const { error: updateError } = await supabase.from('content_items').update({ client_notified_at: new Date().toISOString() }).eq('id', item.id).is('client_notified_at', null);
    if (updateError) { setError(updateError.message); return; }
    await supabase.from('portal_tasks').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('content_id', item.id).eq('task_type', 'admin_review').eq('status', 'open');
    await notifyUsers(clients.map(person => person.id), item.id, 'Content ready for review', `${item.title} is ready for your approval.`, 'review');
    await notifyUsers([session.user.id], item.id, 'Client notified', `The client has been notified about ${item.title}.`, 'sent');
    setNotice('Client notified. A review task has been added to their My Tasks page.');
    await load();
  }

  async function markNotificationRead(notification) {
    const { error: updateError } = await supabase.from('portal_notifications').update({ read_at: new Date().toISOString() }).eq('id', notification.id);
    if (updateError) setError(updateError.message);
    else setNotifications(current => current.map(row => row.id === notification.id ? { ...row, read_at: new Date().toISOString() } : row));
  }

  async function markAllRead() {
    const { error: updateError } = await supabase.from('portal_notifications').update({ read_at: new Date().toISOString() }).eq('user_id', session.user.id).is('read_at', null);
    if (updateError) setError(updateError.message);
    else setNotifications(current => current.map(row => ({ ...row, read_at: row.read_at || new Date().toISOString() })));
  }

  async function completeTask(task) {
    const { error: updateError } = await supabase.from('portal_tasks').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', task.id);
    if (updateError) setError(updateError.message);
    else { setNotice('Task marked complete.'); await load(); }
  }

  const isGraphicContent = item => ['Static Post', 'Carousel', 'Story'].includes(item?.content_type);
  const isVideoContent = item => ['Reel', 'Long-form Video'].includes(item?.content_type);

  async function createItem(event) {
    event.preventDefault(); setError('');
    const payload = { ...form, due_date: form.due_date || null, board_month: form.board_month || selectedMonth, drive_url: form.drive_url.trim() || null, created_by: session.user.id };
    const { data: createdItem, error: insertError } = await supabase.from('content_items').insert(payload).select().single();
    if (insertError) { setError(insertError.message); return; }
    if (form.stage === 'Idea' && isGraphicContent(createdItem)) {
      const { data: designers } = await supabase.from('profiles').select('id').ilike('role', 'designer');
      if (designers?.length) await notifyUsers(designers.map(person => person.id), createdItem.id, 'New graphic post idea', `${createdItem.title} has been added to the content board.`, 'graphic_post');
    } else if (form.stage === 'Idea' && isVideoContent(createdItem)) {
      const { data: admins } = await supabase.from('profiles').select('id').ilike('role', 'admin');
      if (admins?.length) {
        await supabase.from('portal_tasks').insert(admins.map(person => ({ assigned_to: person.id, created_by: session.user.id, content_id: createdItem.id, title: `Video production: ${createdItem.title}`, description: 'New Reel/video idea added for Admin editing.', task_type: 'video_editing', status: 'open', due_date: createdItem.due_date || null })));
        await notifyUsers(admins.map(person => person.id), createdItem.id, 'New video idea', `${createdItem.title} is ready for your editing workflow.`, 'video');
      }
    }
    setNotice('Content added successfully.'); setShowCreate(false);
    setSelectedMonth(form.board_month || selectedMonth);
    setForm({ title: '', content_type: 'Reel', platform: 'Instagram', priority: 'Medium', stage: 'Idea', due_date: '', board_month: selectedMonth, drive_url: '', brief: '' });
    await load();
  }

  async function updateStage(item, stage) {
    setError('');
    const stageUpdate = stage === 'Review' && role === 'designer' ? { stage, client_notified_at: null } : (stage === 'Live' && role === 'admin' ? { stage, posted_at: new Date().toISOString() } : { stage });
    const { error: updateError } = await supabase.from('content_items').update(stageUpdate).eq('id', item.id);
    if (updateError) setError(updateError.message);
    else {
      setItems(current => current.map(row => row.id === item.id ? { ...row, ...stageUpdate } : row));
      if (selected?.id === item.id) setSelected({ ...selected, ...stageUpdate });
      if (stage === 'Editing' && role === 'admin' && isGraphicContent(item)) {
        const { data: designers } = await supabase.from('profiles').select('id').ilike('role', 'designer');
        if (designers?.length) await notifyUsers(designers.map(person => person.id), item.id, 'Graphic post ready', `${item.title} is ready for design/editing.`, 'graphic_post');
      }
      if (stage === 'Editing' && role === 'admin' && isVideoContent(item)) {
        const { data: admins } = await supabase.from('profiles').select('id').ilike('role', 'admin');
        if (admins?.length) {
          await supabase.from('portal_tasks').insert(admins.map(person => ({ assigned_to: person.id, created_by: session.user.id, content_id: item.id, title: `Video editing: ${item.title}`, description: 'Video/Reel is in Editing and assigned to Admin.', task_type: 'video_editing', status: 'open', due_date: item.due_date || null })));
          await notifyUsers(admins.map(person => person.id), item.id, 'Video ready for editing', `${item.title} is ready for your editing workflow.`, 'video');
        }
      }
      if (stage === 'Live' && role === 'admin') {
        const { data: clients } = await supabase.from('profiles').select('id').eq('role', 'client');
        if (clients?.length) await notifyUsers(clients.map(person => person.id), item.id, 'Content is now live', `${item.title} has been marked Live.`, 'live');
      }
      if (stage === 'Review' && role === 'designer') {
        setNotice('Submitted for review. Admin will receive a task and notification.');
        await load();
      }
    }
  }

  async function archiveItem(item) {
    if (role !== 'admin' || !item) return;
    if (!window.confirm(`Move “${item.title}” to the archive? You can restore it later.`)) return;
    const { error: archiveError } = await supabase.from('content_items').update({ archived_at: new Date().toISOString(), archived_by: session.user.id }).eq('id', item.id);
    if (archiveError) { setError(archiveError.message); return; }
    setSelected(current => current?.id === item.id ? null : current);
    setDraggedId(null); setNotice('Content moved to Archive.'); await load();
  }

  async function restoreItem(item) {
    if (role !== 'admin' || !item) return;
    const { error: restoreError } = await supabase.from('content_items').update({ archived_at: null, archived_by: null }).eq('id', item.id);
    if (restoreError) { setError(restoreError.message); return; }
    setSelected(null); setNotice('Content restored to the board.'); await load();
  }

  async function permanentlyDeleteItem(item) {
    if (role !== 'admin' || !item?.archived_at) return;
    if (!window.confirm(`Permanently delete “${item.title}”? This cannot be undone.`)) return;
    const { error: deleteError } = await supabase.from('content_items').delete().eq('id', item.id);
    if (deleteError) { setError(deleteError.message); return; }
    setSelected(null); setNotice('Content permanently deleted.'); await load();
  }

  async function saveItemDetails() {
    if (!selected) return;
    setError('');
    const updates = role === 'admin'
      ? { title: editTitle.trim(), brief: editBrief, content_type: editContentType, platform: editPlatform, priority: editPriority, board_month: editBoardMonth, drive_url: editDriveUrl.trim() || null, due_date: editDueDate || null }
      : { board_month: editBoardMonth, drive_url: editDriveUrl.trim() || null, due_date: editDueDate || null };
    if (role === 'admin' && !updates.title) { setError('Content title cannot be empty.'); return; }
    const { error: updateError } = await supabase.from('content_items').update(updates).eq('id', selected.id);
    if (updateError) { setError(updateError.message); return; }
    const updated = { ...selected, ...updates };
    setSelected(updated); setItems(current => current.map(item => item.id === selected.id ? updated : item));
    setSelectedMonth(editBoardMonth); setEditingDetails(false); setNotice('Content details saved.');
  }

  async function decide(item, approval) {
    setError('');
    const nextStage = approval === 'Approved' ? 'Completed' : 'Editing';
    const { error: updateError } = await supabase.from('content_items')
      .update({ approval, stage: nextStage, client_feedback: feedback })
      .eq('id', item.id);
    if (updateError) { setError(updateError.message); return; }
    if (role === 'client') {
      const recipients = [...new Set([item.created_by].filter(Boolean))];
      const { data: admins } = await supabase.from('profiles').select('id').ilike('role', 'admin');
      const targets = [...new Set([...recipients, ...(admins || []).map(p => p.id)])];
      await notifyUsers(targets, item.id, `Client ${approval.toLowerCase()}`, `${item.title}${feedback ? `: ${feedback}` : ''}`, 'client_feedback');
      await supabase.from('portal_tasks').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('content_id', item.id).eq('assigned_to', session.user.id).eq('status', 'open');

    }
    const decisionMessage = `${approval} — moved to ${nextStage}${feedback ? ': ' + feedback : ''}`;
    const { error: logError } = await supabase.from('activity_log').insert({
      content_id: item.id, actor_id: session.user.id, event_type: 'client_decision', message: decisionMessage
    });
    if (logError) setError(`Decision saved and moved to ${nextStage}, but activity log could not be written: ${logError.message}`);
    else setNotice(`${approval} — content moved to ${nextStage}.`);
    setFeedback(''); setSelected(null); await load();
  }

  const activeItems = useMemo(() => items.filter(item => !item.archived_at), [items]);
  const archivedItems = useMemo(() => items.filter(item => item.archived_at), [items]);
  const visibleRoleItems = useMemo(() => role === 'client' ? activeItems.filter(item => item.stage !== 'Review' || item.client_notified_at) : activeItems, [activeItems, role]);
  const monthItems = useMemo(() => visibleRoleItems.filter(item => (item.board_month || '2026-12') === selectedMonth), [visibleRoleItems, selectedMonth]);
  const myTasks = useMemo(() => tasks.filter(task => task.assigned_to === session?.user?.id), [tasks, session]);
  const openTasks = useMemo(() => myTasks.filter(task => task.status === 'open'), [myTasks]);
  const unreadCount = notifications.filter(item => !item.read_at).length;
  const filtered = useMemo(() => monthItems.filter(item => `${item.title} ${item.code || ''} ${item.brief || ''}`.toLowerCase().includes(query.toLowerCase())), [monthItems, query]);
  const visibleItems = filtered;
  const archivedMonthItems = useMemo(() => archivedItems.filter(item => (item.board_month || '2026-12') === selectedMonth && `${item.title} ${item.code || ''}`.toLowerCase().includes(query.toLowerCase())), [archivedItems, selectedMonth, query]);
  const graphicItems = useMemo(() => monthItems.filter(item => ['Static Post', 'Carousel', 'Story'].includes(item.content_type)), [monthItems]);
  const reelItems = useMemo(() => monthItems.filter(item => item.content_type === 'Reel'), [monthItems]);
  const countStages = (list) => Object.fromEntries(stages.map(stage => [stage, list.filter(item => item.stage === stage).length]));
  const graphicStageCounts = useMemo(() => countStages(graphicItems), [graphicItems]);
  const reelStageCounts = useMemo(() => countStages(reelItems), [reelItems]);
  const monthDate = new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)) - 1, 1);
  const calendarCells = useMemo(() => {
    const year = Number(selectedMonth.slice(0, 4)); const month = Number(selectedMonth.slice(5, 7)) - 1;
    const first = new Date(year, month, 1); const startOffset = (first.getDay() + 6) % 7;
    const count = new Date(year, month + 1, 0).getDate();
    return [...Array(startOffset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  }, [selectedMonth]);

  function changeMonth(delta) {
    const next = new Date(monthDate.getFullYear(), monthDate.getMonth() + delta, 1);
    setSelectedMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  }
  function openCreate(stage = 'Idea') {
    setForm(current => ({ ...current, stage, board_month: selectedMonth })); setShowCreate(true);
  }
  function driveLink(item) {
    if (!item.drive_url) return null;
    return <a className="drive-link" href={item.drive_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}><Link2 size={13} /> Open Drive <ExternalLink size={12} /></a>;
  }

  if (!isConfigured) return <div className="setup"><div className="brand">RMH <span>CONTENT PORTAL</span></div><h1>Connect your Supabase project</h1><p>Create <code>.env.local</code> in the project root and add the project values.</p><pre>VITE_SUPABASE_URL=your_project_url{"\n"}VITE_SUPABASE_ANON_KEY=your_publishable_key</pre><p>Never use a service-role or secret key in frontend code.</p></div>;
  if (!session) return <main className="login"><div className="brand">RMH <span>CONTENT PORTAL</span></div><section className="loginbox"><p className="eyebrow">WORKSPACE ACCESS</p><h1>Welcome back.</h1><p className="muted">Sign in to your Remodel My Home content workspace.</p><form onSubmit={signIn}><label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label><label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label><button className="primary" type="submit">Sign in</button></form>{error && <p className="error">{error}</p>}</section></main>;

  return <div className="app">
    <aside>
      <div className="brand">RMH <span>CONTENT PORTAL</span></div>
      <nav>
        <button className={tab === 'Board' ? 'active' : ''} onClick={() => { setTab('Board'); setSelected(null); }}><LayoutDashboard size={17} /> Content board</button>
        <button className={tab === 'Calendar' ? 'active' : ''} onClick={() => { setTab('Calendar'); setSelected(null); }}><CalendarDays size={17} /> Calendar</button>
        <button className={tab === 'Tasks' ? 'active' : ''} onClick={() => { setTab('Tasks'); setSelected(null); }}><ClipboardList size={17} /> My Tasks {openTasks.length > 0 && <span className="nav-count">{openTasks.length}</span>}</button>
      </nav>
      {role !== 'client' && <div className="presence-panel"><div className="presence-title"><Users size={14} /> Team online <b>{onlineMembers.length}</b></div>{onlineMembers.length ? onlineMembers.map(person => <div className="presence-person" key={person.user_id}><i /> <span>{person.display_name}</span><small>{person.user_id === session.user.id ? 'You' : person.role}</small></div>) : <p>Connecting to team status…</p>}</div>}
      <div className="sidebottom"><div className="avatar">{profile?.display_name?.[0] || 'R'}</div><div className="profile-copy"><b>{profile?.display_name || session.user.email}</b><small>{role || 'Member'}</small></div><button className="iconbtn" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div>
    </aside>

    <main className="main">
      <header><div><p className="eyebrow">REMODEL MY HOME / WORKSPACE</p><h1>{tab === 'Board' ? 'Content board' : tab === 'Calendar' ? 'Publishing calendar' : 'My Tasks'}</h1></div><div className="header-actions"><span className="role">{role || 'Member'}</span><div className="notification-wrap"><button className="iconbtn notification-trigger" onClick={() => setShowNotifications(v => !v)} aria-label="Notifications" title="Notifications"><Bell size={18}/>{unreadCount > 0 && <i>{unreadCount > 9 ? '9+' : unreadCount}</i>}</button>{showNotifications && <div className="notification-popover"><div className="notification-head"><b>Notifications</b><button onClick={markAllRead}>Mark all read</button></div>{notifications.length ? notifications.slice(0,12).map(n => <button className={`notification-row ${!n.read_at ? 'unread' : ''}`} key={n.id} onClick={async () => { await markNotificationRead(n); setShowNotifications(false); const item = items.find(row => row.id === n.content_id); if (item) { setSelected(item); setTab('Board'); setFeedback(item.client_feedback || ''); } }}><span className="notification-dot"/><span><b>{n.title}</b><small>{n.message}</small><em>{new Date(n.created_at).toLocaleString()}</em></span></button>) : <p className="empty-state">You're all caught up.</p>}</div>}</div><button className="iconbtn" onClick={load} aria-label="Refresh content" title="Refresh"><RefreshCw size={17} /></button></div></header>
      {!selected && tab !== 'Tasks' && <div className="monthbar"><div><small>BOARD MONTH</small><strong>{monthLabel(selectedMonth)}</strong><span>Showing content assigned to this month</span></div><div className="month-controls"><button className="iconbtn" onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft size={17} /></button><input type="month" value={selectedMonth} onChange={e => e.target.value && setSelectedMonth(e.target.value)} aria-label="Select board month" /><button className="iconbtn" onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight size={17} /></button></div></div>}
      {error && <div className="alert error">{error}</div>}{notice && <div className="alert">{notice}</div>}

      {!selected && tab === 'Board' && <>
        <div className="stats">
          <div className="stat-card stat-total"><span className="stat-icon"><Layers3 size={19} /></span><small>Month content</small><strong>{monthItems.length}</strong><em>All planned content</em></div>
          <div className="stat-card stat-production"><span className="stat-icon"><Activity size={19} /></span><small>In production</small><strong>{monthItems.filter(item => ['Editing', 'Review'].includes(item.stage)).length}</strong><em>Editing or in review</em></div>
          <div className="stat-card stat-approval"><span className="stat-icon"><Clock3 size={19} /></span><small>Awaiting approval</small><strong>{monthItems.filter(item => item.stage === 'Review' && item.approval === 'Pending').length}</strong><em>Needs a decision</em></div>
          <div className="stat-card stat-complete"><span className="stat-icon"><CheckCircle2 size={19} /></span><small>Completed / Live</small><strong>{monthItems.filter(item => ['Completed', 'Live'].includes(item.stage)).length}</strong><em>Finished content</em></div>
        </div>
        <div className="type-stat-grid">
          <section className="type-stat-panel graphics-panel">
            <div className="type-stat-heading"><span className="type-stat-icon"><Layers3 size={18} /></span><div><h2>Graphics stats</h2><p>{graphicItems.length} graphics in this month</p></div><span className="type-total">{graphicItems.length}</span></div>
            <div className="type-stage-grid">
              {stages.map(stage => <div className={`type-stage type-${stage.toLowerCase()}`} key={stage}><span>{stage}</span><b>{graphicStageCounts[stage]}</b></div>)}
            </div>
          </section>
          <section className="type-stat-panel reels-panel">
            <div className="type-stat-heading"><span className="type-stat-icon"><Clapperboard size={18} /></span><div><h2>Reels stats</h2><p>{reelItems.length} reels in this month</p></div><span className="type-total">{reelItems.length}</span></div>
            <div className="type-stage-grid">
              {stages.map(stage => <div className={`type-stage type-${stage.toLowerCase()}`} key={stage}><span>{stage}</span><b>{reelStageCounts[stage]}</b></div>)}
            </div>
          </section>
        </div>
        <div className="toolbar"><div className="search"><Search size={16} /><input placeholder="Search content..." value={query} onChange={e => setQuery(e.target.value)} /></div><div className="board-toolbar-actions"><span>{archiveView ? archivedMonthItems.length : visibleItems.length} items shown</span>{role === 'admin' && <button className={`archive-toggle ${archiveView ? 'active' : ''}`} onClick={() => { setArchiveView(v => !v); setSelected(null); }}><Archive size={15}/>{archiveView ? 'Back to board' : `Archive${archivedItems.length ? ` (${archivedItems.length})` : ''}`}</button>}</div></div>
      </>}

      {loading ? <div className="panel">Loading your content...</div> : selected ? <section className="detail-page"><button className="back-button" onClick={() => setSelected(null)}><ArrowLeft size={17} /> Back to board</button><div className="detail-heading"><div><p className="eyebrow">{selected.content_type} {selected.code ? `/ ${selected.code}` : ''}</p><h1>{selected.title}</h1></div><div className="detail-heading-actions">{role === 'admin' && !selected.archived_at && <button className="secondary" onClick={() => setEditingDetails(value => !value)}><PencilRuler size={15}/>{editingDetails ? 'Cancel editing' : 'Edit content'}</button>}<span className={`status-pill stage-${selected.stage.toLowerCase()}`}>{selected.stage}</span></div></div>
        <div className="detail-grid"><div className="detail-main panel"><h2>Content details</h2><div className="detail-fields">{editingDetails && role === 'admin' ? <><label>Content heading<input value={editTitle} onChange={e => setEditTitle(e.target.value)} /></label><label>Content type<select value={editContentType} onChange={e => setEditContentType(e.target.value)}>{['Reel', 'Static Post', 'Carousel', 'Story', 'Ad', 'Long-form Video'].map(value => <option key={value}>{value}</option>)}</select></label><label>Platform<select value={editPlatform} onChange={e => setEditPlatform(e.target.value)}>{['Instagram', 'Facebook', 'Pinterest', 'TikTok', 'YouTube', 'Multiple'].map(value => <option key={value}>{value}</option>)}</select></label><label>Priority<select value={editPriority} onChange={e => setEditPriority(e.target.value)}>{['High', 'Medium', 'Low'].map(value => <option key={value}>{value}</option>)}</select></label></> : <><div><small>Board month</small><b>{monthLabel(selected.board_month || '2026-12')}</b></div><div><small>Content type</small><b>{selected.content_type}</b></div><div><small>Platform</small><b>{selected.platform}</b></div><div><small>Priority</small><b>{selected.priority}</b></div><div><small>Due date</small><b>{selected.due_date || 'Not set'}</b></div><div><small>Approval</small><b>{selected.approval || 'Pending'}</b></div></>}</div>
          <div className="detail-section"><h3>Board month, due date & Drive link</h3>{role !== 'client' ? <div className="detail-edit-grid">{role === 'admin' && <><label>Board month<input type="month" value={editBoardMonth} onChange={e => setEditBoardMonth(e.target.value)} /></label><label>Due date<input type="date" value={editDueDate} onChange={e => setEditDueDate(e.target.value)} /></label></>}<label className="wide-field">Google Drive URL<input type="url" placeholder="Paste Google Drive file or folder link" value={editDriveUrl} onChange={e => setEditDriveUrl(e.target.value)} /></label><button className="primary save-details" onClick={saveItemDetails}>Save details</button></div> : <>{selected.drive_url ? <a href={selected.drive_url} target="_blank" rel="noreferrer">Open Google Drive <ExternalLink size={14} /></a> : <p className="muted">No Drive link added yet.</p>}</>}</div>
          {role !== 'client' && <div className="detail-section"><h3>Internal Brief / Notes</h3>{role === 'admin' && editingDetails ? <textarea className="admin-brief-editor" value={editBrief} onChange={e => setEditBrief(e.target.value)} placeholder="Add more notes, instructions, or context..." /> : <p>{selected.brief || 'No brief provided.'}</p>}{role === 'admin' && editingDetails && <button className="primary save-details" onClick={saveItemDetails}>Save all changes</button>}</div>}{selected.reference_url && <div className="detail-section"><h3>Reference</h3><a href={selected.reference_url} target="_blank" rel="noreferrer">Open reference <ExternalLink size={14} /></a></div>}{selected.client_feedback && <div className="detail-section"><h3>Client feedback</h3><p>{selected.client_feedback}</p></div>}</div>
          <div className="detail-side panel"><h2>Workflow</h2><span className={`status-pill stage-${selected.stage.toLowerCase()}`}>{selected.stage}</span>{role !== 'client' && <label>Move to stage<select value={selected.stage} onChange={e => updateStage(selected, e.target.value)}>{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label>}<p className="muted">Approval status</p><span className={`approval ${(selected.approval || '').toLowerCase().replaceAll(' ', '-')}`}>{selected.approval || 'Pending'}</span>
            {role === 'admin' && selected.stage === 'Review' && <div className="admin-notify-box"><b>{selected.client_notified_at ? 'Client has been notified' : 'Admin quality check'}</b><p>{selected.client_notified_at ? 'This item is already available in the client task center.' : 'Check the content first. Notify Client will create a review task and send an in-portal notification.'}</p>{!selected.client_notified_at && <button className="primary" onClick={() => notifyClient(selected)}><Bell size={15}/> Notify Client</button>}</div>}
            {role === 'admin' && <div className="admin-content-actions">{selected.archived_at ? <><p>This item is archived and hidden from the active board.</p><button className="primary" onClick={() => restoreItem(selected)}><RotateCcw size={15}/> Restore to board</button><button className="danger" onClick={() => permanentlyDeleteItem(selected)}><Trash2 size={15}/> Delete permanently</button></> : <button className="archive-button" onClick={() => archiveItem(selected)}><Archive size={15}/> Move to Archive</button>}</div>}
            {role === 'client' && selected.stage === 'Review' && selected.client_notified_at && <><label className="feedback-label">Feedback<textarea value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="Tell the team what works or needs changing." /></label><div className="decision"><button className="primary" onClick={() => decide(selected, 'Approved')}><Check size={16} /> Approve</button><button className="secondary" onClick={() => decide(selected, 'Changes Requested')}><MessageSquare size={16} /> Need Changes</button><button className="danger" onClick={() => decide(selected, 'Rejected')}><X size={16} /> Reject</button></div></>}
          </div></div></section>
      : tab === 'Tasks' ? <section className="tasks-page"><div className="tasks-intro"><div><h2>Your work, in one place.</h2><p className="muted">Tasks assigned to your account, with links back to the content.</p></div><span className="task-total">{openTasks.length} open</span></div>{openTasks.length ? <div className="task-list">{openTasks.map(task => { const linkedItem = items.find(item => item.id === task.content_id); return <article className="task-card" key={task.id}><div className="task-card-icon"><ClipboardList size={19}/></div><div className="task-card-copy"><div className="task-card-top"><b>{task.title}</b><span className={`task-kind ${task.task_type}`}>{String(task.task_type || 'task').replaceAll('_',' ')}</span></div><p>{task.description || 'No additional instructions.'}</p><small>{linkedItem ? `${linkedItem.content_type} · ${linkedItem.stage}` : 'Workspace task'}{task.due_date ? ` · Due ${task.due_date}` : ''}</small></div><div className="task-actions">{linkedItem && <button className="secondary" onClick={() => { setSelected(linkedItem); setFeedback(linkedItem.client_feedback || ''); setTab('Board'); }}>Open content</button>}{role !== 'client' && <button className="primary" onClick={() => completeTask(task)}><CheckCheck size={15}/> Complete</button>}</div></article>; })}</div> : <div className="empty-tasks"><ClipboardList size={34}/><h3>You're all caught up.</h3><p>No open tasks assigned to you right now.</p></div>}</section>
      : tab === 'Board' ? (archiveView && role === 'admin' ? <section className="archive-list">{archivedMonthItems.length ? archivedMonthItems.map(item => <article className="archive-card" key={item.id}><div><span className="type">{item.content_type} · {item.code || 'No code'}</span><h3>{item.title}</h3><small>Archived {new Date(item.archived_at).toLocaleDateString()}</small></div><div className="archive-card-actions"><button className="secondary" onClick={() => setSelected(item)}>View</button><button className="primary" onClick={() => restoreItem(item)}><RotateCcw size={14}/> Restore</button><button className="danger" onClick={() => permanentlyDeleteItem(item)}><Trash2 size={14}/> Delete</button></div></article>) : <div className="empty-tasks"><Archive size={32}/><h3>Archive is empty</h3><p>Archived content for this month will appear here.</p></div>}</section> : <><div className="board">{stages.map(stage => { const stageItems = visibleItems.filter(item => item.stage === stage); return <section className={`column ${draggedId ? 'drag-active' : ''}`} key={stage} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const item = items.find(row => row.id === draggedId); if (item && item.stage !== stage) updateStage(item, stage); setDraggedId(null); }}><div className="colhead"><b><span className={`column-stage-icon stage-${stage.toLowerCase()}`}>{React.createElement(stageIcons[stage], { size: 14 })}</span>{stage}</b><div className="column-tools"><span>{stageItems.length}</span>{role !== 'client' && <button className="column-add" title={`Add content to ${stage}`} onClick={() => openCreate(stage)}><Plus size={15} /></button>}</div></div>{stageItems.map(item => <article className={`item ${draggedId === item.id ? 'is-dragging' : ''}`} key={item.id} draggable={role !== 'client'} onDragStart={() => setDraggedId(item.id)} onDragEnd={() => setDraggedId(null)}><div className="itemtop"><span className="type">{item.content_type}</span><span className={`priority ${(item.priority || 'medium').toLowerCase()}`}>{item.priority}</span></div><h3>{item.title}</h3>{item.drive_url ? <div className="card-drive">{driveLink(item)}</div> : <div className="file-name">No Drive link added</div>}<div className="item-status-line"><span className={`status-pill stage-${item.stage.toLowerCase()}`}>{item.stage}</span><span className={`approval ${(item.approval || '').toLowerCase().replaceAll(' ', '-')}`}>{item.approval || 'Pending'}</span></div>{item.due_date && <small className="due-label">Due {item.due_date}</small>}<div className="itemfoot"><button className="details-button" onClick={() => { setSelected(item); setFeedback(item.client_feedback || ''); }}>View details <ArrowLeft size={14} /></button></div>{role !== 'client' && <div className="drag-hint"><GripVertical size={12} /> Drag to move</div>}</article>)}</section>; })}</div>{role === 'admin' && draggedId && <div className="drag-trash-zone" onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }} onDragLeave={e => e.currentTarget.classList.remove('drag-over')} onDrop={e => { e.preventDefault(); const item = items.find(row => row.id === draggedId); e.currentTarget.classList.remove('drag-over'); if (item) archiveItem(item); setDraggedId(null); }}><Trash2 size={20}/><span>Drop here to archive</span></div>}</> )
      : <section className="calendar-wrap panel"><div className="calendar-heading"><div><h2>{monthLabel(selectedMonth)}</h2><p className="muted">Content dates for this board month</p></div><div className="calendar-nav"><button className="iconbtn" onClick={() => changeMonth(-1)}><ChevronLeft size={17} /></button><button className="iconbtn" onClick={() => changeMonth(1)}><ChevronRight size={17} /></button></div></div><div className="calendar-grid">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <div className="calendar-weekday" key={day}>{day}</div>)}{calendarCells.map((day, index) => { const dateKey = day ? `${selectedMonth}-${String(day).padStart(2, '0')}` : null; const dayItems = dateKey ? filtered.filter(item => itemDay(item) === dateKey) : []; return <div className={`calendar-cell ${day ? '' : 'empty'}`} key={`${index}-${day || 'blank'}`}>{day && <><b>{day}</b>{dayItems.map(item => <button className={`calendar-item stage-${item.stage.toLowerCase()}`} key={item.id} onClick={() => { setSelected(item); setFeedback(item.client_feedback || ''); }} title={item.title}>{item.title}</button>)}</>}</div>; })}</div><div className="calendar-unscheduled"><h3>Without a due date</h3>{filtered.filter(item => !itemDay(item)).length ? filtered.filter(item => !itemDay(item)).map(item => <button key={item.id} onClick={() => { setSelected(item); setFeedback(item.client_feedback || ''); }}>{item.title} <span>{item.stage}</span></button>) : <p className="muted">All items in this month have dates, or there is no undated content.</p>}</div></section>}
    </main>
    {role !== 'client' && <button className="floating-create" onClick={() => openCreate()} aria-label="Create new content"><Plus size={21} /><span>New Content</span></button>}
    {showCreate && <div className="modalback" onClick={() => setShowCreate(false)}><section className="modal create-modal" onClick={e => e.stopPropagation()}><button className="close" onClick={() => setShowCreate(false)} aria-label="Close"><X /></button><p className="eyebrow">REMODEL MY HOME</p><h2>Create new content</h2><p className="muted">Add a new item to your content workspace.</p><form className="create-popup" onSubmit={createItem}><label>Content title<input placeholder="Enter content title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required /></label><div className="form-row"><label>Content type<select value={form.content_type} onChange={e => setForm({ ...form, content_type: e.target.value })}><option>Reel</option><option>Static Post</option><option>Carousel</option><option>Story</option><option>Ad</option><option>Long-form Video</option></select></label><label>Platform<select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })}><option>Instagram</option><option>Facebook</option><option>Pinterest</option><option>TikTok</option><option>YouTube</option><option>Multiple</option></select></label></div><div className="form-row"><label>Priority<select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}><option>High</option><option>Medium</option><option>Low</option></select></label><label>Starting stage<select value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })}>{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label></div><div className="form-row"><label>Board month<input type="month" value={form.board_month} onChange={e => setForm({ ...form, board_month: e.target.value })} required /></label><label>Due date<input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></label></div><label>Google Drive URL<input type="url" placeholder="Paste Google Drive video or poster link" value={form.drive_url} onChange={e => setForm({ ...form, drive_url: e.target.value })} /></label><label>Brief / Notes<textarea placeholder="Add instructions or references..." value={form.brief} onChange={e => setForm({ ...form, brief: e.target.value })} /></label><div className="form-actions"><button type="button" className="secondary" onClick={() => setShowCreate(false)}>Cancel</button><button className="primary" type="submit"><Plus size={16} /> Create content</button></div></form></section></div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
