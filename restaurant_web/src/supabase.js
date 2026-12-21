import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';

const SUPABASE_URL = 'https://supabase.allonssy.com';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzczMzk5MzMwLCJleHAiOjIwODg3NTkzMzB9.iujKi-cLEPYQklHsS1VI-FNc8WVKwi9sMtqbS4AAIjw';

import {adminClient} from './admin_session.js?v=2';
import {testClient} from './code_session.js?v=channels4';
export const supabase = adminClient(createClient,SUPABASE_URL,SUPABASE_ANON_KEY) ?? testClient(createClient,SUPABASE_URL,SUPABASE_ANON_KEY) ?? createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
