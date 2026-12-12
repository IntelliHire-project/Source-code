import apiInstance from './apiInstance';

export const submitApplication = async (vacancyId) => {
  const response = await apiInstance.post('/applications', { vacancyId });
  return response.data;
};

export const fetchApplications = async () => {
  const response = await apiInstance.get('/applications');
  return response.data;
};

export const getApplication = async (id) => {
  const response = await apiInstance.get(`/applications/${encodeURIComponent(id)}`);
  return response.data;
};
