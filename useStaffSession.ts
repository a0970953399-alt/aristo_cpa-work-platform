import { useEffect, useRef, useState } from 'react';
import type { GoogleUserProfile, LoginProfile, User } from './types';
import { TaskService } from './taskService';
import { GoogleIntegrationService } from './googleIntegrationService';

/**
 * Before signing in only the public login list is read. The full staff list is
 * loaded once the signed-in Google account is known to belong to active staff.
 */
export const useStaffSession = () => {
  const [loginProfiles, setLoginProfiles] = useState<LoginProfile[]>(() => TaskService.getLoginProfiles());
  const [users, setUsers] = useState<User[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [googleUserUid, setGoogleUserUid] = useState<string | null>(null);
  // undefined: not known yet; null: this Google account is not (or no longer) linked.
  const [ownProfile, setOwnProfile] = useState<GoogleUserProfile | null | undefined>(undefined);
  const [loginTargetId, setLoginTargetId] = useState<string | null>(null);
  const hadProfileRef = useRef(false);

  const isSignedIn = currentUser !== null;
  const canReadUsers = Boolean(googleUserUid) && (Boolean(ownProfile) || isSignedIn);

  useEffect(() => {
    if (isSignedIn) return;
    return TaskService.subscribeLoginProfiles(setLoginProfiles, error => {
      console.error('Login profile sync failed:', error);
    });
  }, [isSignedIn]);

  useEffect(() => GoogleIntegrationService.observeAuth(user => {
    setGoogleUserUid(user?.uid || null);
  }), []);

  useEffect(() => {
    hadProfileRef.current = false;
    setOwnProfile(undefined);
    if (!googleUserUid) return;
    const unsubscribe = TaskService.subscribeOwnGoogleProfile(googleUserUid, (profile, confirmed) => {
      if (profile) {
        hadProfileRef.current = true;
        setOwnProfile(profile);
        return;
      }
      if (hadProfileRef.current) {
        // Losing the connection must not sign anyone out; only a confirmed removal does.
        if (!confirmed) return;
        setCurrentUser(null);
        void GoogleIntegrationService.signOut().catch(error => console.error('Google sign-out failed:', error));
      }
      setOwnProfile(null);
    }, error => {
      console.error('Own profile sync failed:', error);
      setOwnProfile(null);
    });
    return () => {
      unsubscribe();
      // Signed out here or in another tab: leave the platform instead of showing stale data.
      if (hadProfileRef.current) setCurrentUser(null);
    };
  }, [googleUserUid]);

  useEffect(() => {
    if (!canReadUsers) return;
    const unsubscribe = TaskService.subscribeUsers(items => {
      setUsers(items);
      setUsersLoaded(true);
    }, error => {
      console.error('User real-time sync failed:', error);
      setUsersLoaded(true);
    });
    return () => {
      unsubscribe();
      setUsers([]);
      setUsersLoaded(false);
    };
  }, [canReadUsers, googleUserUid]);

  useEffect(() => {
    if (!googleUserUid) return;
    const linkedUser = users.find(user => user.googleUid === googleUserUid);
    if (!linkedUser) return;
    if (loginTargetId && String(linkedUser.id) !== String(loginTargetId)) return;
    if (linkedUser.isActive === false) {
      setCurrentUser(null);
      void GoogleIntegrationService.signOut().catch(error => console.error('Google sign-out failed:', error));
      return;
    }
    setCurrentUser(linkedUser);
  }, [googleUserUid, loginTargetId, users]);

  const logout = async () => {
    try {
      await GoogleIntegrationService.signOut();
      setLoginTargetId(null);
      setCurrentUser(null);
    } catch (error) {
      console.error('Google sign-out failed:', error);
    }
  };

  // Only while reopening an existing session. During a login attempt the login screen must
  // stay mounted, because it shows the result.
  const isRestoring = !isSignedIn && !loginTargetId && Boolean(googleUserUid)
    && (ownProfile === undefined || (ownProfile !== null && !usersLoaded));

  return {
    currentUser, users, loginProfiles, isRestoring,
    // The full list may arrive just after a login; the dashboard waits for it.
    isDirectoryReady: usersLoaded,
    login: setCurrentUser, setLoginTargetId, logout,
  };
};
