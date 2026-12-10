import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable,
  RefreshControl, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { File, UploadType } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000').replace(/\/$/, '');

async function request(path, { token, ...options } = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await expoFetch(`${API_URL}${path}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

const pretty = (status) => status?.toLowerCase().replaceAll('_', ' ') || 'open';
const timeLabel = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

function Brand({ small = false }) {
  return <View style={styles.brandRow}><View style={styles.brandMark}><Text style={styles.brandLetter}>F</Text></View><View><Text style={[styles.brandName, small && styles.brandNameSmall]}>fieldnotes</Text><Text style={styles.brandCaption}>FIELD OPERATIONS</Text></View></View>;
}

function SignIn({ onSignedIn }) {
  const [email, setEmail] = useState('reporter@example.com');
  const [password, setPassword] = useState('Reporter123!');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true); setError('');
    try {
      const session = await request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      if (session.user.role !== 'REPORTER') throw new Error('Sign in with a reporter account.');
      await SecureStore.setItemAsync('fieldnotes-session', JSON.stringify(session));
      onSignedIn(session);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" backgroundColor="#f5f4ef"/><KeyboardAvoidingView style={styles.loginWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={styles.loginTop}><Brand/><View style={styles.loginOrb}><Text style={styles.orbStar}>✳</Text></View><Text style={styles.kicker}>FIELD REPORTER / 01</Text><Text style={styles.loginTitle}>Make the{ '\n' }<Text style={styles.italic}>signal clear.</Text></Text><Text style={styles.loginSub}>Capture the issue. Add a photo. We’ll take it from there.</Text></View>
    <View style={styles.form}><Text style={styles.label}>WORK EMAIL</Text><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={styles.input}/><Text style={styles.label}>PASSWORD</Text><TextInput value={password} onChangeText={setPassword} secureTextEntry style={styles.input}/>{!!error && <Text style={styles.error}>{error}</Text>}<Pressable style={[styles.button, busy && styles.buttonBusy]} onPress={submit} disabled={busy}><Text style={styles.buttonText}>{busy ? 'Signing in…' : 'Open field app'} <Text style={styles.buttonArrow}>↗</Text></Text></Pressable><Text style={styles.demo}>LOCAL DEMO · reporter@example.com</Text></View>
  </KeyboardAvoidingView></SafeAreaView>;
}

function TicketRow({ ticket }) {
  return <View style={styles.ticketRow}><View style={styles.ticketRowTop}><View style={[styles.statusPill, styles[`status_${ticket.status?.toLowerCase()}`]]}><View style={styles.statusDot}/><Text style={styles.statusText}>{pretty(ticket.status)}</Text></View><Text style={styles.date}>{timeLabel(ticket.updatedAt || ticket.createdAt)}</Text></View><Text style={styles.ticketTitle}>{ticket.title}</Text><Text style={styles.ticketDescription} numberOfLines={2}>{ticket.description}</Text><View style={styles.ticketRowBottom}><Text style={styles.priority}>PRIORITY <Text style={styles.priorityValue}>{ticket.priority}</Text></Text>{ticket.agentSummary ? <Text style={styles.aiTag}>✳ AGENT REVIEWED</Text> : null}</View></View>;
}

function ReporterHome({ session, onSignOut }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tickets, setTickets] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try { const result = await request('/api/tickets', { token: session.token }); setTickets(result.tickets); setError(''); }
    catch (err) { setError(err.message); }
    finally { setRefreshing(false); }
  }, [session.token]);
  useEffect(() => { refresh(); const timer = setInterval(() => refresh(), 7000); return () => clearInterval(timer); }, [refresh]);

  async function choosePhoto(source) {
    try {
      const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { Alert.alert('Permission needed', source === 'camera' ? 'Allow camera access to take an incident photo.' : 'Allow photo access to attach an incident image.'); return; }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.82 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.82 });
      if (!result.canceled && result.assets?.[0]) setPhoto(result.assets[0]);
    } catch (err) { Alert.alert('Could not attach image', err.message); }
  }

  async function submit() {
    if (!title.trim() || !description.trim()) { Alert.alert('A little more detail', 'Add a short title and describe what happened.'); return; }
    setBusy(true); setError('');
    try {
      if (photo) {
        const file = new File(photo.uri);
        const upload = await file.upload(`${API_URL}/api/tickets`, {
          uploadType: UploadType.MULTIPART,
          fieldName: 'image',
          mimeType: photo.mimeType || file.type || 'image/jpeg',
          parameters: { title: title.trim(), description: description.trim() },
          headers: { Authorization: `Bearer ${session.token}` },
        });
        let body = {};
        try { body = JSON.parse(upload.body); } catch {}
        if (upload.status < 200 || upload.status >= 300) throw new Error(body.error || `Upload failed (${upload.status})`);
      } else {
        await request('/api/tickets', {
          token: session.token,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title.trim(), description: description.trim() }),
        });
      }
      setTitle(''); setDescription(''); setPhoto(null); await refresh();
      Alert.alert('Report received', 'Your incident is in the queue. You can follow its status below.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" backgroundColor="#f5f4ef"/><View style={styles.homeHeader}><Brand small/><Pressable onPress={onSignOut} style={styles.signOut}><Text style={styles.signOutText}>SIGN OUT ↗</Text></Pressable></View>
    <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh(true)} tintColor="#4c699c"/>}>
      <View style={styles.welcome}><Text style={styles.kicker}>FIELD REPORTER / 01</Text><Text style={styles.pageTitle}>What’s happening{ '\n' }<Text style={styles.italic}>out there?</Text></Text><Text style={styles.welcomeSub}>Send a clear report. The response team is listening.</Text></View>
      <View style={styles.formCard}><View style={styles.cardHeading}><View><Text style={styles.sectionKicker}>NEW SIGNAL</Text><Text style={styles.cardTitle}>Log an incident</Text></View><Text style={styles.step}>01 / 02</Text></View>
        <Text style={styles.label}>SHORT TITLE</Text><TextInput value={title} onChangeText={setTitle} maxLength={200} placeholder="e.g. Access gate is stuck open" placeholderTextColor="#a6afba" style={styles.input}/>
        <Text style={[styles.label, styles.descriptionLabel]}>WHAT DID YOU SEE?</Text><TextInput value={description} onChangeText={setDescription} maxLength={10000} multiline textAlignVertical="top" placeholder="Where is it? What happened? Who is affected?" placeholderTextColor="#a6afba" style={[styles.input, styles.textArea]}/>
        <View style={styles.photoHead}><Text style={styles.label}>PHOTO <Text style={styles.optional}>OPTIONAL</Text></Text>{photo && <Pressable onPress={() => setPhoto(null)}><Text style={styles.removePhoto}>REMOVE</Text></Pressable>}</View>
        {photo ? <View style={styles.photoPreview}><Image source={{ uri: photo.uri }} style={styles.previewImage}/><View style={styles.photoInfo}><Text style={styles.photoName} numberOfLines={1}>{photo.fileName || 'Incident photo'}</Text><Text style={styles.photoHint}>Ready to attach</Text></View><Text style={styles.photoCheck}>✓</Text></View> : <View style={styles.photoButtons}><Pressable onPress={() => choosePhoto('camera')} style={styles.photoButton}><Text style={styles.photoIcon}>◉</Text><Text style={styles.photoButtonText}>Take photo</Text></Pressable><Pressable onPress={() => choosePhoto('library')} style={styles.photoButton}><Text style={styles.photoIcon}>▧</Text><Text style={styles.photoButtonText}>Choose from library</Text></Pressable></View>}
        {!!error && <Text style={styles.error}>{error}</Text>}<Pressable style={[styles.button, busy && styles.buttonBusy]} onPress={submit} disabled={busy}><Text style={styles.buttonText}>{busy ? 'Sending report…' : 'Send incident report'} <Text style={styles.buttonArrow}>↗</Text></Text></Pressable><Text style={styles.privacyNote}>Your location is not collected. Only the details you enter are shared.</Text>
      </View>
      <View style={styles.feedHeading}><View><Text style={styles.sectionKicker}>YOUR FIELD FEED</Text><Text style={styles.cardTitle}>Recent reports <Text style={styles.feedCount}>{tickets.length.toString().padStart(2, '0')}</Text></Text></View><View style={styles.liveLabel}><View style={styles.liveDot}/><Text style={styles.liveText}>LIVE</Text></View></View>
      {tickets.length ? <View style={styles.ticketList}>{tickets.map((ticket) => <TicketRow key={ticket.id} ticket={ticket}/>)}</View> : <View style={styles.emptyFeed}><Text style={styles.emptyIcon}>⌁</Text><Text style={styles.emptyTitle}>Your feed starts here.</Text><Text style={styles.emptyText}>Once you send a report, its status will show up here.</Text></View>}
      <Text style={styles.footer}>FIELDNOTES · INCIDENT RESPONSE</Text>
    </ScrollView></SafeAreaView>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => { SecureStore.getItemAsync('fieldnotes-session').then((value) => { if (value) setSession(JSON.parse(value)); }).catch(() => {}).finally(() => setLoading(false)); }, []);
  async function signOut() { await SecureStore.deleteItemAsync('fieldnotes-session'); setSession(null); }
  if (loading) return <SafeAreaView style={styles.loader}><ActivityIndicator color="#4c699c"/></SafeAreaView>;
  return session ? <ReporterHome session={session} onSignOut={signOut}/> : <SignIn onSignedIn={setSession}/>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f5f4ef' }, loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f5f4ef' },
  loginWrap: { flex: 1, justifyContent: 'space-between', paddingHorizontal: 28, paddingTop: 28, paddingBottom: 22 },
  loginTop: { flex: 1, justifyContent: 'center', position: 'relative' }, brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 }, brandMark: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#cbe0cd', alignItems: 'center', justifyContent: 'center' }, brandLetter: { fontSize: 23, fontFamily: 'Georgia', fontStyle: 'italic', color: '#355240' }, brandName: { fontSize: 15, letterSpacing: -0.4, fontWeight: '700', color: '#23354b' }, brandNameSmall: { fontSize: 13 }, brandCaption: { fontSize: 7, letterSpacing: 1.2, color: '#8490a0', marginTop: 1 }, loginOrb: { position: 'absolute', right: 3, top: '26%', width: 86, height: 86, borderRadius: 44, backgroundColor: '#e3e9ea', alignItems: 'center', justifyContent: 'center' }, orbStar: { fontSize: 35, color: '#657d9c' }, kicker: { color: '#78889a', fontSize: 9, letterSpacing: 1.4, fontWeight: '600', marginBottom: 10 }, loginTitle: { fontSize: 43, lineHeight: 46, letterSpacing: -1.6, fontWeight: '600', color: '#23354b' }, italic: { fontFamily: 'Georgia', fontStyle: 'italic', color: '#61779a', fontWeight: '400' }, loginSub: { color: '#7c8998', fontSize: 12, lineHeight: 19, marginTop: 13, maxWidth: 250 }, form: { gap: 9, paddingBottom: 8 }, label: { fontSize: 9, letterSpacing: 1, color: '#69788a', fontWeight: '700', marginTop: 5 }, input: { height: 43, borderWidth: 1, borderColor: '#e0e4e8', backgroundColor: '#fff', borderRadius: 6, paddingHorizontal: 12, fontSize: 12, color: '#26394d' }, button: { height: 46, backgroundColor: '#365dc0', alignItems: 'center', justifyContent: 'center', borderRadius: 6, marginTop: 9, shadowColor: '#315ccf', shadowOpacity: 0.16, shadowRadius: 7, shadowOffset: { width: 0, height: 3 }, elevation: 2 }, buttonBusy: { opacity: 0.65 }, buttonText: { color: '#fff', fontWeight: '700', fontSize: 12, letterSpacing: 0.1 }, buttonArrow: { fontSize: 15, marginLeft: 9 }, demo: { textAlign: 'center', color: '#9aa4b0', fontSize: 8, letterSpacing: 1.1, marginTop: 7 }, error: { color: '#b35748', backgroundColor: '#fff0ed', borderRadius: 5, padding: 9, fontSize: 11 },
  homeHeader: { height: 60, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: '#e8e8e2', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, signOut: { padding: 8 }, signOutText: { fontSize: 8, letterSpacing: 1, color: '#748195', fontWeight: '600' }, scrollContent: { padding: 20, paddingBottom: 42 }, welcome: { paddingTop: 18, paddingBottom: 23 }, pageTitle: { fontSize: 35, lineHeight: 39, letterSpacing: -1.4, color: '#23354b', fontWeight: '600' }, welcomeSub: { color: '#7d8997', fontSize: 11, marginTop: 9 }, formCard: { padding: 17, backgroundColor: '#fff', borderRadius: 9, borderWidth: 1, borderColor: '#e7e8e3', shadowColor: '#3a485a', shadowOpacity: 0.035, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 }, cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }, sectionKicker: { fontSize: 8, color: '#8190a0', letterSpacing: 1.3, fontWeight: '600', marginBottom: 5 }, cardTitle: { fontSize: 19, color: '#293b50', letterSpacing: -0.4, fontWeight: '600' }, step: { color: '#a1aab5', fontSize: 8, letterSpacing: 1 }, descriptionLabel: { marginTop: 15 }, textArea: { height: 91, paddingTop: 11, lineHeight: 17 }, photoHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 15 }, optional: { color: '#a4adb8', fontWeight: '400', fontSize: 8 }, removePhoto: { color: '#a6584c', fontSize: 8, letterSpacing: 1 }, photoButtons: { flexDirection: 'row', gap: 8, marginTop: 8 }, photoButton: { flex: 1, height: 55, borderRadius: 6, borderWidth: 1, borderColor: '#e3e7ec', borderStyle: 'dashed', backgroundColor: '#fafbfd', flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' }, photoIcon: { fontSize: 16, color: '#60799e' }, photoButtonText: { fontSize: 9, color: '#607086', fontWeight: '600' }, photoPreview: { marginTop: 8, borderRadius: 6, backgroundColor: '#f7f9fa', borderWidth: 1, borderColor: '#e4e8ec', padding: 7, flexDirection: 'row', alignItems: 'center', gap: 9 }, previewImage: { width: 43, height: 43, borderRadius: 4, backgroundColor: '#e7ebef' }, photoInfo: { flex: 1 }, photoName: { fontSize: 10, color: '#42546a', fontWeight: '600' }, photoHint: { fontSize: 9, color: '#93a0ad', marginTop: 3 }, photoCheck: { marginRight: 4, color: '#5a956f', fontSize: 16 }, privacyNote: { textAlign: 'center', color: '#a0a9b3', fontSize: 8, marginTop: 10, lineHeight: 12 },
  feedHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 28, marginBottom: 12 }, feedCount: { fontSize: 11, color: '#8393a6', fontWeight: '400' }, liveLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 3 }, liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#61a578' }, liveText: { color: '#718b78', fontSize: 8, letterSpacing: 1 }, ticketList: { gap: 9 }, ticketRow: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#e8e9e5', padding: 13 }, ticketRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, statusPill: { borderRadius: 4, paddingVertical: 4, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', gap: 5 }, status_open: { backgroundColor: '#fff2e7' }, status_triaged: { backgroundColor: '#eef1ff' }, status_resolved: { backgroundColor: '#edf7ef' }, statusDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#ba7a47' }, statusText: { textTransform: 'uppercase', fontSize: 8, letterSpacing: 0.5, color: '#946440', fontWeight: '600' }, date: { fontSize: 8, color: '#9ba5b0' }, ticketTitle: { color: '#2c3e53', fontSize: 14, fontWeight: '600', marginTop: 10 }, ticketDescription: { color: '#7b8795', fontSize: 10, lineHeight: 15, marginTop: 4 }, ticketRowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#f0f1ef', marginTop: 10, paddingTop: 9 }, priority: { color: '#a0a9b4', fontSize: 8, letterSpacing: 0.6 }, priorityValue: { color: '#667589', fontWeight: '700' }, aiTag: { color: '#5c73af', fontSize: 8, letterSpacing: 0.5 }, emptyFeed: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#dfe4e8', borderRadius: 8, alignItems: 'center', padding: 25, backgroundColor: '#fafaf8' }, emptyIcon: { color: '#7c91b0', fontSize: 24 }, emptyTitle: { fontFamily: 'Georgia', fontSize: 16, color: '#435771', marginTop: 8 }, emptyText: { fontSize: 10, color: '#9aa4af', marginTop: 5, textAlign: 'center', lineHeight: 15 }, footer: { color: '#adb5bd', textAlign: 'center', fontSize: 7, letterSpacing: 1.4, marginTop: 29 },
});
