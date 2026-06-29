#!/usr/bin/env node

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv(path.resolve(process.cwd(), '.env'));

const BASE_URL = process.env.API_URL || 'http://localhost:3000';

let accessToken = null;
let refreshToken = null;
let currentUser = null;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function request(method, path, body, auth) {
  const url = BASE_URL + path;
  const headers = { 'Content-Type': 'application/json' };
  if (auth && accessToken) {
    headers['Authorization'] = 'Bearer ' + accessToken;
  }

  const opts = { method: method, headers: headers };
  if (body) opts.body = JSON.stringify(body);

  console.log('');
  console.log('--> ' + method + ' ' + url);
  if (body) console.log('    Body: ' + JSON.stringify(body, null, 2));

  try {
    const res = await fetch(url, opts);
    const status = res.status;
    const text = await res.text();
    let raw = null;

    try {
      raw = JSON.parse(text);
    } catch (e) {
      raw = text || '(empty)';
    }

    console.log('<-- ' + status);
    if (typeof raw === 'object' && raw !== null) {
      console.log('    Response: ' + JSON.stringify(raw, null, 2));
    } else {
      console.log('    Response: ' + raw);
    }

    var data = raw;
    if (data && data.success && data.data) {
      data = data.data;
    }

    return { status: status, data: data };
  } catch (err) {
    console.log('<-- ERROR: ' + err.message);
    return { status: 0, data: null };
  }
}

async function doLogin() {
  const email = await ask('  Email: ');
  const password = await ask('  Password: ');
  const r = await request('POST', '/auth/login', { email: email, password: password }, false);

  if (r.status === 200 && r.data && r.data.accessToken) {
    accessToken = r.data.accessToken;
    refreshToken = r.data.refreshToken;
    currentUser = r.data.user;
    console.log('\n  Login successful!');
  } else {
    console.log('\n  Login failed.');
  }
}

async function doTestLogin() {
  console.log('  Available roles: student, admin, parent');
  const role = await ask('  Role: ');
  if (role !== 'student' && role !== 'admin' && role !== 'parent') {
    console.log('\n  Invalid role.');
    return;
  }
  const r = await request('POST', '/auth/test-login', { role: role }, false);

  if (r.status === 200 && r.data && r.data.accessToken) {
    accessToken = r.data.accessToken;
    refreshToken = r.data.refreshToken;
    currentUser = r.data.user;
    console.log('\n  Test login as ' + role + ' successful!');
  } else {
    console.log('\n  Test login failed (disabled in production).');
  }
}

function printSession() {
  console.log('');
  console.log('--- Current Session ---');
  if (accessToken) {
    console.log('  Access Token:  ' + accessToken.substring(0, 30) + '...');
    if (currentUser) {
      console.log('  User ID:       ' + currentUser.id);
      console.log('  Email:         ' + (currentUser.email || 'n/a'));
    }
  } else {
    console.log('  Not authenticated.');
  }
  console.log('------------------------');
}

async function doGetProfile() {
  if (!accessToken) {
    console.log('\n  Not authenticated. Login first.');
    return;
  }
  const r = await request('GET', '/profile/me', null, true);

  if (r.status === 200 && r.data) {
    console.log('\n  --- Profile Summary ---');
    console.log('  User Type:     ' + (r.data.userType || 'n/a'));
    console.log('  Internal ID:   ' + (r.data.internalUserId || 'n/a'));

    if (r.data.studentProfile) {
      var p = r.data.studentProfile;
      console.log('  Profile Type:  ' + p.profileType);
      console.log('  Display Name:  ' + (p.displayName || '(not set)'));
      console.log('  Avatar URL:    ' + (p.avatarUrl || '(not set)'));
      console.log('  Language:      ' + (p.preferredLanguage || '(not set)'));
      console.log('  Timezone:      ' + (p.timezone || '(not set)'));
    }

    if (r.data.adminProfile) {
      var a = r.data.adminProfile;
      console.log('  Profile Type:  ' + a.profileType);
      console.log('  Display Name:  ' + (a.displayName || '(not set)'));
      console.log('  Avatar URL:    ' + (a.avatarUrl || '(not set)'));
      console.log('  Department:    ' + (a.department || '(not set)'));
    }

    if (!r.data.studentProfile && !r.data.adminProfile) {
      console.log('  (No profile found)');
    }
    console.log('  ----------------------');
  }
}

async function doUpdateProfile() {
  if (!accessToken) {
    console.log('\n  Not authenticated. Login first.');
    return;
  }

  console.log('');
  console.log('  Leave a field blank to skip it.');
  console.log('  Type "null" to clear a field.');
  console.log('');

  const displayName = await ask('  Display Name: ');
  const avatarUrl = await ask('  Avatar URL: ');
  const preferredLanguage = await ask('  Preferred Language (student only): ');
  const timezone = await ask('  Timezone (student only): ');
  const department = await ask('  Department (admin only): ');

  var body = {};

  if (displayName === 'null') {
    body.displayName = null;
  } else if (displayName.trim() !== '') {
    body.displayName = displayName.trim();
  }

  if (avatarUrl === 'null') {
    body.avatarUrl = null;
  } else if (avatarUrl.trim() !== '') {
    body.avatarUrl = avatarUrl.trim();
  }

  if (preferredLanguage === 'null') {
    body.preferredLanguage = null;
  } else if (preferredLanguage.trim() !== '') {
    body.preferredLanguage = preferredLanguage.trim();
  }

  if (timezone === 'null') {
    body.timezone = null;
  } else if (timezone.trim() !== '') {
    body.timezone = timezone.trim();
  }

  if (department === 'null') {
    body.department = null;
  } else if (department.trim() !== '') {
    body.department = department.trim();
  }

  if (Object.keys(body).length === 0) {
    console.log('\n  No fields to update. Skipping.');
    return;
  }

  const r = await request('PATCH', '/profile/me', body, true);

  if (r.status === 200 && r.data) {
    console.log('\n  Profile updated successfully!');
  } else {
    console.log('\n  Update failed.');
  }
}

async function doQuickUpdate() {
  if (!accessToken) {
    console.log('\n  Not authenticated. Login first.');
    return;
  }

  console.log('');
  console.log('  Quick update presets:');
  console.log('  1) Set display name only');
  console.log('  2) Set language + timezone (student)');
  console.log('  3) Set department (admin)');
  console.log('  4) Clear all optional fields');
  console.log('');

  const choice = (await ask('  > ')).trim();

  var body = {};

  if (choice === '1') {
    const name = await ask('  New display name: ');
    if (name.trim() === '') return;
    body.displayName = name.trim();
  } else if (choice === '2') {
    const lang = await ask('  Language (e.g. ar, en): ');
    const tz = await ask('  Timezone (e.g. Asia/Riyadh): ');
    if (lang.trim() !== '') body.preferredLanguage = lang.trim();
    if (tz.trim() !== '') body.timezone = tz.trim();
  } else if (choice === '3') {
    const dept = await ask('  Department: ');
    if (dept.trim() === '') return;
    body.department = dept.trim();
  } else if (choice === '4') {
    body.displayName = null;
    body.avatarUrl = null;
    body.preferredLanguage = null;
    body.timezone = null;
    body.department = null;
  } else {
    console.log('\n  Invalid choice.');
    return;
  }

  if (Object.keys(body).length === 0) {
    console.log('\n  Nothing to update.');
    return;
  }

  const r = await request('PATCH', '/profile/me', body, true);

  if (r.status === 200 && r.data) {
    console.log('\n  Profile updated!');
  } else {
    console.log('\n  Update failed.');
  }
}

async function main() {
  console.log('==========================================');
  console.log('  AIM Platform - Profile Endpoint Tester');
  console.log('  Server: ' + BASE_URL);
  console.log('==========================================');

  while (true) {
    printSession();

    console.log('');
    console.log('  --- Auth ---');
    console.log('  1) Login              POST /auth/login');
    console.log('  2) Test Login (dev)   POST /auth/test-login');
    console.log('');
    console.log('  --- Profile ---');
    console.log('  3) Get My Profile     GET  /profile/me');
    console.log('  4) Update Profile     PATCH /profile/me');
    console.log('  5) Quick Update       PATCH /profile/me (presets)');
    console.log('');
    console.log('  0) Exit');
    console.log('');

    const choice = (await ask('  > ')).trim();

    if (choice === '1') await doLogin();
    else if (choice === '2') await doTestLogin();
    else if (choice === '3') await doGetProfile();
    else if (choice === '4') await doUpdateProfile();
    else if (choice === '5') await doQuickUpdate();
    else if (choice === '0' || choice === 'q' || choice === 'exit') {
      console.log('\n  Bye!\n');
      rl.close();
      process.exit(0);
    } else {
      console.log('\n  Invalid choice.');
    }
  }
}

main();
