import apiInstance from './apiInstance';

// Submit the selected CV to the vacancy's scoring endpoint rather than the old application endpoint.
export const submitApplication = async (vacancyId, cvId) => {
  const response = await apiInstance.post(`/vacancies/${encodeURIComponent(vacancyId)}/apply`, { cvId });
  return response.data;
};

// The candidate-specific endpoint returns applications with their matching results.
export const fetchApplications = async () => {
  const response = await apiInstance.get('/applications/my');
  return response.data;
};

export const getApplication = async (id) => {
  const response = await apiInstance.get(`/applications/${encodeURIComponent(id)}`);
  return response.data;
};
