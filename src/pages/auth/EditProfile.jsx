import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { todayDateStr } from '../../utils/golf/dailyGolf';
import AuthLayout from './AuthLayout';
import styles from './Login.module.css';
import PlayerAvatar from '../../components/PlayerAvatar';
import { processAvatarFile, saveUserPhotoURL, clearUserPhoto } from '../../utils/social/profilePhoto';
import { useTrustedPhoto } from '../../hooks/useTrustedPhoto';
import { primePhoto } from '../../utils/social/photoDirectory';

export default function EditProfile() {
  const navigate = useNavigate();
  const user = auth.currentUser;

  // Parse stored displayName into first / rest-of-name
  const nameParts = (user?.displayName || '').trim().split(/\s+/);
  const [firstName, setFirstName] = useState(nameParts[0] || '');
  const [lastName, setLastName] = useState(nameParts.slice(1).join(' ') || '');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  // Read from the same directory every other avatar reads from, rather than
  // keeping a second copy in local state. The two used to drift: this screen
  // showed the new picture the instant it saved while every other screen in the
  // app still had the old one, which reads as "it half-saved".
  const photoURL = useTrustedPhoto(user?.uid);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const fileInputRef = useRef(null);

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;
    setPhotoError('');
    setPhotoSaving(true);
    try {
      const dataUrl = await processAvatarFile(file);
      await saveUserPhotoURL(user.uid, dataUrl);
      // Seed the directory with what the SERVER just accepted, so the change
      // shows here and everywhere else immediately instead of waiting out the
      // cache. This is not a way round the moderation — control only reaches
      // this line if setProfilePhoto approved and wrote the photo.
      primePhoto(user.uid, dataUrl);
    } catch (err) {
      setPhotoError(err.message || 'Failed to update photo. Try again.');
    } finally {
      setPhotoSaving(false);
    }
  };

  /**
   * Taking your own picture down.
   *
   * It goes through setProfilePhoto's { clear: true } path rather than writing
   * the field, because `photoURL` is in protectedUserFields() and the rules
   * refuse it to the client whatever the value — null included. A direct
   * setDoc here would fail in production and nowhere else; the rules test
   * "A PLAYER CANNOT CLEAR THEIR OWN PHOTO EITHER" is what says so out loud.
   *
   * No confirmation. Removing a photo costs one tap to undo — you pick another
   * one — and this repo has already learned once, from a player who lost an
   * upgraded building to a slipped thumb, that a confirmation is for things
   * that cannot be got back.
   */
  const handlePhotoRemove = async () => {
    setPhotoError('');
    setPhotoSaving(true);
    try {
      await clearUserPhoto();
      primePhoto(user.uid, null);
    } catch (err) {
      setPhotoError(err?.message || 'Could not remove your photo. Try again.');
    }
    setPhotoSaving(false);
  };

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  const handleSaveName = async () => {
    setProfileError('');
    setProfileSuccess('');
    if (!firstName.trim()) {
      setProfileError('First name is required.');
      return;
    }
    setProfileSaving(true);
    try {
      const displayName = `${firstName.trim()} ${lastName.trim()}`.trim();
      await updateProfile(user, { displayName });
      // Sync to the shared users doc so OTHER players see the new name
      // (leaderboards, friends lists, etc. resolve names from users/{uid})
      await setDoc(doc(db, 'users', user.uid), { displayName }, { merge: true });
      // If they already posted today's golf score, refresh the name on it too
      try {
        const scoreRef = doc(db, 'dailyGolfScores', `${todayDateStr()}_${user.uid}`);
        const snap = await getDoc(scoreRef);
        if (snap.exists()) await setDoc(scoreRef, { name: displayName }, { merge: true });
      } catch {
        // back-filling today's golf row with the new name. The profile itself is
        // already saved; this only stops the leaderboard showing the old one
        // until tomorrow
      }
      setProfileSuccess('Name updated!');
    } catch {
      setProfileError('Failed to update name. Try again.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Fill in all password fields.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (!/[!@#$%^&*(),.?":{}|<>]/.test(newPassword)) {
      setPasswordError('New password must contain at least one special character.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setPasswordSaving(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setPasswordSuccess('Password updated!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        setPasswordError('Current password is incorrect.');
      } else if (err.code === 'auth/too-many-requests') {
        setPasswordError('Too many attempts. Try again later.');
      } else {
        setPasswordError('Failed to update password. Try again.');
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <AuthLayout>
      <div className={styles.loginBox}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 28 }}>
          <button aria-label="Back"
            onClick={() => navigate('/home')}
            style={{ background: 'none', border: 'none', color: 'white', fontSize: 22, cursor: 'pointer', padding: '0 12px 0 0', lineHeight: 1 }}
          >
            &#8592;
          </button>
          <h1 className={styles.title} style={{ margin: 0, fontSize: 26 }}>Edit Profile</h1>
        </div>

        {/* ── PROFILE PHOTO ─────────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 28 }}>
          <PlayerAvatar
            uid={user?.uid}
            name={user?.displayName}
            style={{ width: 72, height: 72, fontSize: '1.6rem' }}
          />
          <div>
            <button
              className={styles.button}
              style={{ width: 'auto', margin: 0, padding: '10px 18px', opacity: photoSaving ? 0.6 : 1 }}
              onClick={() => fileInputRef.current?.click()}
              disabled={photoSaving}
            >
              {photoSaving ? 'Uploading...' : photoURL ? 'Change Photo' : 'Add Photo'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              style={{ display: 'none' }}
            />
            {photoURL && (
              <button
                className={styles.button}
                style={{
                  width: 'auto', margin: '8px 0 0', padding: '10px 18px',
                  background: 'rgba(239,68,68,0.18)', color: '#f87171',
                  border: '1px solid rgba(239,68,68,0.3)',
                  opacity: photoSaving ? 0.6 : 1,
                }}
                onClick={handlePhotoRemove}
                disabled={photoSaving}
              >
                Remove Photo
              </button>
            )}
            {photoError && <p className={styles.errorText} style={{ marginTop: 8, marginBottom: 0 }}>{photoError}</p>}
          </div>
        </div>

        {/* ── NAME & EMAIL ──────────────────────────────────────── */}
        <div style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: 24, marginBottom: 24 }}>

          <label className={styles.label}>First Name</label>
          <input
            className={styles.input}
            value={firstName}
            onChange={e => setFirstName(e.target.value)}
            placeholder="First Name"
          />

          <label className={styles.label}>Last Name</label>
          <input
            className={styles.input}
            value={lastName}
            onChange={e => setLastName(e.target.value)}
            placeholder="Last Name"
          />

          <label className={styles.label}>Email</label>
          <input
            className={styles.input}
            value={user?.email || ''}
            readOnly
            style={{ opacity: 0.55, cursor: 'default' }}
          />

          {profileError && <p className={styles.errorText} style={{ marginTop: 10 }}>{profileError}</p>}
          {profileSuccess && <p className={styles.successText} style={{ marginTop: 10 }}>{profileSuccess}</p>}

          <button
            className={styles.button}
            onClick={handleSaveName}
            disabled={profileSaving}
            style={{ opacity: profileSaving ? 0.6 : 1 }}
          >
            {profileSaving ? 'Saving...' : 'Save Name'}
          </button>
        </div>

        {/* ── CHANGE PASSWORD ───────────────────────────────────── */}
        <div>
          <h2 style={{ color: 'white', fontSize: 20, fontWeight: 700, marginBottom: 2, marginTop: 0 }}>
            Change Password
          </h2>

          <label className={styles.label}>Current Password</label>
          <div className={styles.passwordInputContainer}>
            <input
              className={styles.input}
              type={showCurrentPw ? 'text' : 'password'}
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              placeholder="Current password"
            />
            <span className={styles.eyeIcon} onClick={() => setShowCurrentPw(p => !p)}>
              {showCurrentPw ? '🙈' : '👁️'}
            </span>
          </div>

          <label className={styles.label}>New Password</label>
          <div className={styles.passwordInputContainer}>
            <input
              className={styles.input}
              type={showNewPw ? 'text' : 'password'}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars, 1 special)"
            />
            <span className={styles.eyeIcon} onClick={() => setShowNewPw(p => !p)}>
              {showNewPw ? '🙈' : '👁️'}
            </span>
          </div>

          <label className={styles.label}>Confirm New Password</label>
          <div className={styles.passwordInputContainer}>
            <input
              className={styles.input}
              type={showConfirmPw ? 'text' : 'password'}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
            />
            <span className={styles.eyeIcon} onClick={() => setShowConfirmPw(p => !p)}>
              {showConfirmPw ? '🙈' : '👁️'}
            </span>
          </div>

          {passwordError && <p className={styles.errorText} style={{ marginTop: 10 }}>{passwordError}</p>}
          {passwordSuccess && <p className={styles.successText} style={{ marginTop: 10 }}>{passwordSuccess}</p>}

          <button
            className={styles.button}
            onClick={handleChangePassword}
            disabled={passwordSaving}
            style={{ opacity: passwordSaving ? 0.6 : 1 }}
          >
            {passwordSaving ? 'Updating...' : 'Update Password'}
          </button>
        </div>

      </div>
    </AuthLayout>
  );
}
