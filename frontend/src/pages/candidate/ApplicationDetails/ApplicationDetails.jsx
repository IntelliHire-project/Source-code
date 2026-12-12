import React, { useContext, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Clock, MapPin } from 'lucide-react';
import { getApplication } from '../../../api/applicationApi';
import { formatApplicationStatus } from '../../../utils/applicationFormatting';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { formatJobDate } from '../jobs/jobFormatting';
import '../MyApplications/applications.css';
import './ApplicationDetails.css';

function ApplicationDetails() {
  const navigate = useNavigate();
  const { applicationId } = useParams();
  const { setPageLabel } = useContext(CandidatePageContext);
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setPageLabel('APPLICATION DETAILS');
  }, [setPageLabel]);

  useEffect(() => {
    // Ignore a response for an application the user has already navigated away from.
    let active = true;
    setApplication(null);
    setLoading(true);
    setError('');
    getApplication(applicationId)
      .then((response) => {
        if (active) setApplication(response.application);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load application:', err);
        setError(err.response?.status === 404
          ? 'Application not found.'
          : 'Unable to load this application. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applicationId, retry]);

  return (
    <div className="application-detail">
      <button type="button" className="application-detail__back" onClick={() => navigate('/candidate/applications')}>
        <ArrowLeft size={16} /> BACK TO MY APPLICATIONS
      </button>
      {loading && <p role="status">Loading application...</p>}
      {error && <div role="alert">{error} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      {application && (
        <>
          <header className="application-detail__header">
            <div className="application-detail__header-info">
              <h1 className="application-detail__title">{application.title}</h1>
              <p className="application-detail__company">
                {application.company}
                <span className="application-detail__company-location"><MapPin size={12} />{application.location}</span>
              </p>
              <div className="application-detail__meta">
                <span className="application-detail__meta-item"><Calendar size={13} />Applied on {formatJobDate(application.appliedAt)}</span>
                <span className="application-detail__meta-item"><Clock size={13} />Application ID: {application.id}</span>
              </div>
            </div>
          </header>
          <section className="application-detail__card">
            <h2 className="application-detail__card-title">Application Status</h2>
            <p className="application-detail__text">{formatApplicationStatus(application.status)}</p>
          </section>
        </>
      )}
    </div>
  );
}

export default ApplicationDetails;
