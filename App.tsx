// src/App.tsx

import React, { Suspense, lazy, useState, useEffect } from 'react';
import LoginScreen from './LoginScreen';
import { useStaffSession } from './useStaffSession';
// 1. 引入通知視窗

const Dashboard = lazy(() => import('./Dashboard'));
const AdminNotification = lazy(() => import('./AdminNotification').then(module => ({
  default: module.AdminNotification,
})));

const AppLoading = () => (
  <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-500 font-medium">
    Loading...
  </div>
);

const App: React.FC = () => {
  const { currentUser, users, loginProfiles, isRestoring, isDirectoryReady, login, setLoginTargetId, logout } = useStaffSession();
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => { setIsLoading(false); }, 500);
    return () => clearTimeout(timer);
  }, []);

  if (isLoading) return <div>Loading...</div>;
  if (isRestoring || (currentUser && !isDirectoryReady)) return <AppLoading />;

  return (
    <>
      {!currentUser ? (
        <LoginScreen
          onLogin={login}
          onGoogleLoginIntent={setLoginTargetId}
          users={loginProfiles}
        />
      ) : (
        <Suspense fallback={<AppLoading />}>
          <Dashboard
            currentUser={currentUser}
            onLogout={logout}
            users={users}
          />
        </Suspense>
      )}

      {/* 🟢 2. 將通知視窗掛在這裡，只有登入後才會運作 */}
      {currentUser && (
        <Suspense fallback={null}>
          <AdminNotification currentUser={currentUser} />
        </Suspense>
      )}
    </>
  );
};

export default App;
