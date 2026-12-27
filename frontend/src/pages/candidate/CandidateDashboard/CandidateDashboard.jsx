import React, { useState, useEffect, useCallback, useMemo, createContext } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import CandidateSidebar from '../../../components/common/CandidateSidebar';
import TopBar from '../../../components/TopBar/TopBar';
import useAuth from '../../../hooks/useAuth';
import { fetchMyInvitations } from '../../../api/assessmentApi';
import {
  filterPendingAssessmentInvites,
  buildAssessmentNotifications,
} from '../../../utils/assessmentInviteUtils';
import '../../../styles/tokens.css';
import '../../../styles/admin.css';
import '../../../styles/candidate.css';

export const CandidatePageContext = createContext();

function CandidateDashboard() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pageLabel, setPageLabel] = useState('CANDIDATE PROFILE');
  const [invitations, setInvitations] = useState([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, updateAuthUser } = useAuth();

  const loadInvitations = useCallback(async () => {
    if (!user?.id) {
      setInvitations([]);
      return;
    }
    try {
      setInvitationsLoading(true);
      const res = await fetchMyInvitations();
      const list = res?.invitations || res?.data?.invitations || [];
      setInvitations(Array.isArray(list) ? list : []);
    } catch {
      // Non-fatal: keep existing invitations state if background refresh fails
    } finally {
      setInvitationsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations, location.pathname]);

  const pendingInvites = useMemo(
    () => filterPendingAssessmentInvites(invitations),
    [invitations]
  );

  const assessmentNotifications = useMemo(
    () => buildAssessmentNotifications(invitations),
    [invitations]
  );

  // Map the auth user to the expected shape, with fallbacks for UI
  const candidateUser = {
    ...user,
    name: user?.fullName || user?.name || 'Candidate User',
    avatar: user?.avatar || 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=280&h=280&q=80',
  };

  return (
    <CandidatePageContext.Provider
      value={{
        setPageLabel,
        user: candidateUser,
        updateAuthUser,
        invitations,
        pendingInvites,
        assessmentNotifications,
        invitationsLoading,
        refreshInvitations: loadInvitations,
      }}
    >
      <div className="admin-theme candidate-dashboard">
        <CandidateSidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          user={candidateUser}
          pendingAssessmentsCount={pendingInvites.length}
        />

        <div className="candidate-dashboard__main">
          <TopBar
            user={candidateUser}
            notificationsCount={pendingInvites.length}
            notifications={assessmentNotifications}
            notificationsLinkPath="/candidate/notifications"
            searchPlaceholder="Search…"
            onSearch={(q) => console.log('Search:', q)}
            onProfileClick={() => navigate('/candidate/profile')}
            onHamburgerClick={() => setSidebarOpen(true)}
            breadcrumbItems={[{ label: pageLabel }]}
          />

          <div className="candidate-dashboard__content">
            <Outlet />
          </div>
        </div>
      </div>
    </CandidatePageContext.Provider>
  );
}

export default CandidateDashboard;
