import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase, isConfigured } from './supabase';
import {
  LayoutDashboard, CalendarDays, LogOut, Plus, Search, Check, X,
  MessageSquare, RefreshCw, ArrowLeft, ExternalLink, ChevronLeft,
  ChevronRight, GripVertical, Users, Link2
} from 'lucide-react';
import './style.css';

const stages = ['Idea', 'Editing', 'Review', 'Completed', 'Scheduled', 'Live'];
const monthLabel = (value) => {
  if (!value) return 'December 2026';
  const [year, month] = value.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
const firstOfMonth = (value) => `${value}-01`;
const itemDay = (item) => item.due_date || (item.scheduled_for ? item.scheduled_for.slice(0, 10) : null);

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
  const [onlineMembers, setOnlineMembers] = useState([]);
  const [editBoardMonth, setEditBoardMonth] = useState('2026-12');
  const [editDriveUrl, setEditDriveUrl] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [form, setForm] = useState({
    title: '', content_type: 'Reel', platform: 'Instagram', priority: 'Medium',
    stage: 'Idea', due_date: '', board_month: '2026-12', drive_url: '', brief: ''
  });

  const role = profile?.role;

  async function load() {
    if (!supabase || !session?.user) return;
    setLoading(true);
    setError('');
