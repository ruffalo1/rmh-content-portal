# RMH Content Portal — Supabase-connected frontend

This is a React/Vite frontend scaffold configured for the Supabase project shown in your screenshot. It includes email/password sign-in, role-aware content board, content creation, stage updates, client approval/change requests, private file uploads, and realtime content refresh.

## 1. Add the public key locally
Copy `.env.example` to `.env.local`, then replace the placeholder with the Supabase **publishable** key you provided:
`VITE_SUPABASE_ANON_KEY=...`

Project URL is already set from the project ID visible in your screenshot:
`https://muuvkqatkvpjkzbzghtx.supabase.co`

Never use a `service_role` or secret key in the frontend.

## 2. Install and run
```bash
npm install
npm run dev
```
Open the local URL Vite prints.

## 3. Create users and profiles
In Supabase Authentication, create/invite the admin, designer, and client users. Add a matching `public.profiles` row for each Auth user UUID and role. Example:
```sql
insert into public.profiles (id, display_name, role)
values ('AUTH_USER_UUID', 'RMH Admin', 'admin');
```
Use `designer` and `client` for the other roles. The user must exist in Supabase Auth first.

## 4. Deploy
Push this folder to a GitHub repository, import it in Vercel, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel environment variables. Then deploy.

## Current scope / caveats
- Database reads/writes and content realtime updates use your Supabase project.
- File upload uses the private `rmh-content` bucket and signed-in storage policies.
- The app is a clean functional first pass, not a pixel-perfect migration of the old localStorage HTML board.
- Notifications table exists in the schema, but automated email/push delivery and notification-generation triggers are not yet configured.
- Calendar tab currently lists dated content rather than a full month grid.
