import apiInstance from './apiInstance';

/**
 * Creates a new vacancy (draft or published).
 * @param {object} vacancyData
 * @returns {Promise<object>}
 */
export const createVacancy = async (vacancyData) => {
  const response = await apiInstance.post('/vacancies', vacancyData);
  return response.data;
};

/**
 * Fetches vacancy details by ID or vacancy code (e.g. VAC-001).
 * @param {string|number} id
 * @returns {Promise<object>}
 */
export const getVacancyById = async (id) => {
  const response = await apiInstance.get(`/vacancies/${id}`);
  return response.data;
};

/**
 * Fetches vacancies with search, filtering, and pagination.
 * @param {object} [params]
 * @returns {Promise<object>}
 */
export const fetchVacancies = async (params = {}) => {
  const response = await apiInstance.get('/vacancies', { params });
  return response.data;
};

// Candidate-facing endpoints only return published, public vacancy fields.
export const fetchPublishedVacancies = async (params = {}) => {
  const response = await apiInstance.get('/vacancies/published', { params });
  return response.data;
};

export const getPublishedVacancyById = async (id) => {
  const response = await apiInstance.get(`/vacancies/published/${encodeURIComponent(id)}`);
  return response.data;
};

/**
 * Updates an existing vacancy.
 * @param {string|number} id
 * @param {object} vacancyData
 * @returns {Promise<object>}
 */
export const updateVacancy = async (id, vacancyData) => {
  const response = await apiInstance.put(`/vacancies/${id}`, vacancyData);
  return response.data;
};

/**
 * Closes an active vacancy.
 * @param {string|number} id
 * @returns {Promise<object>}
 */
export const closeVacancy = async (id) => {
  const response = await apiInstance.patch(`/vacancies/${id}/close`);
  return response.data;
};

/**
 * Fetches dynamically ranked applicants for a vacancy (ordered by DENSE_RANK).
 */
export const fetchVacancyRankings = async (id) => {
  const response = await apiInstance.get(`/vacancies/${encodeURIComponent(id)}/rankings`);
  return response.data;
};

/**
 * Recalculates rankings for all applications of a vacancy using latest criteria/weights.
 */
export const recalculateVacancyRankings = async (id) => {
  const response = await apiInstance.post(`/vacancies/${encodeURIComponent(id)}/rankings/recalculate`);
  return response.data;
};

/**
 * Updates an applicant's status (applied, shortlisted, rejected).
 */
export const updateVacancyApplicationStatus = async (vacancyId, applicationId, status) => {
  const response = await apiInstance.patch(
    `/vacancies/${encodeURIComponent(vacancyId)}/applications/${encodeURIComponent(applicationId)}/status`,
    { status }
  );
  return response.data;
};
