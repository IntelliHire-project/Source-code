import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  Briefcase,
  Tag,
  Info,
  ChevronRight,
  Calendar,
  Layers,
  Plus,
  X,
  CalendarRange,
  RotateCcw,
  Save,
  Eye,
  Trash2,
  AlertCircle,
  GraduationCap,
  Sliders,
  Send,
  Check,
} from 'lucide-react';
import RecruiterSidebar from '../../../components/common/RecruiterSidebar';
import TopBar from '../../../components/TopBar/TopBar';
import CalendarPicker from '../../../components/common/CalendarPicker';
import PillToggleGroup from '../../../components/common/PillToggleGroup';
import ProgressBar from '../../../components/common/ProgressBar';
import InsightPanel from '../../../components/common/InsightPanel';
import { createVacancy, updateVacancy, getVacancyById } from '../../../api/vacancyApi';
import { VACANCIES } from '../../../data/vacancies';
import '../../../style.css';
import './CreateVacancyPage.css';

const EXPERIENCE_OPTIONS = [
  { label: 'Junior', value: 'junior' },
  { label: 'Mid-Level', value: 'mid-level' },
  { label: 'Senior', value: 'senior' },
  { label: 'Lead', value: 'lead' },
];

const CATEGORY_SUGGESTIONS = [
  'Engineering',
  'Design',
  'Marketing',
  'Sales',
  'HR',
  'Finance',
  'Operations',
  'Legal',
  'Product',
  'Customer Support',
];

const WORK_MODE_OPTIONS = [
  { label: 'Remote', value: 'remote' },
  { label: 'Hybrid', value: 'hybrid' },
  { label: 'Onsite', value: 'onsite' },
];

const JOB_TYPE_OPTIONS = [
  { label: 'Full-Time', value: 'full-time' },
  { label: 'Part-Time', value: 'part-time' },
  { label: 'Contract', value: 'contract' },
  { label: 'Internship', value: 'internship' },
];

const LOCATION_SUGGESTIONS = [
  'London, UK',
  'New York, USA',
  'San Francisco, USA',
  'Berlin, Germany',
];

const COMMON_SKILL_SUGGESTIONS = [
  'React.js',
  'Node.js',
  'JavaScript',
  'TypeScript',
  'PostgreSQL',
  'Docker',
  'Python',
  'FastAPI',
  'AWS',
  'Redis',
  'Kubernetes',
  'CI/CD',
  'Git',
  'Tailwind CSS',
  'Redux',
  'MongoDB',
  'REST APIs',
  'Linux',
];

const IMPORTANCE_WEIGHT_OPTIONS = [
  { value: 5, label: '5 - Critical' },
  { value: 4, label: '4 - High' },
  { value: 3, label: '3 - Moderate' },
  { value: 2, label: '2 - Low' },
  { value: 1, label: '1 - Nice to have' },
];

const EDUCATION_LEVEL_OPTIONS = ['Bachelor', 'Master', 'PhD', 'Diploma', 'None'];

const ASSESSMENT_OPTIONS = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
];

function AutocompleteInput({ suggestions, value, onChange, placeholder, label, hint, id }) {
  const [inputValue, setInputValue] = useState(value || '');
  const [filtered, setFiltered] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapperRef = useRef(null);

  useEffect(() => {
    setInputValue(value || '');
  }, [value]);

  useEffect(() => {
    if (inputValue.length === 0) {
      setFiltered([]);
      setIsOpen(false);
      return;
    }
    const matches = suggestions.filter(
      (s) => s.toLowerCase().includes(inputValue.toLowerCase())
    );
    setFiltered(matches);
    setIsOpen(matches.length > 0);
    setActiveIdx(-1);
  }, [inputValue, suggestions]);

  useEffect(() => {
    const handleClick = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const select = (suggestion) => {
    setInputValue(suggestion);
    onChange(suggestion);
    setIsOpen(false);
    setActiveIdx(-1);
  };

  const handleChange = (e) => {
    setInputValue(e.target.value);
    onChange(e.target.value);
  };

  const handleKeyDown = (e) => {
    if (!isOpen) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIdx((prev) => Math.min(prev + 1, filtered.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIdx((prev) => Math.max(prev - 1, 0));
        break;
      case 'Enter':
        e.preventDefault();
        if (activeIdx >= 0) {
          select(filtered[activeIdx]);
        }
        break;
      case 'Escape':
        setIsOpen(false);
        setActiveIdx(-1);
        break;
    }
  };

  const highlight = (text, query) => {
    if (!query) return text;
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <strong className="autocomplete-highlight">{text.slice(idx, idx + query.length)}</strong>
        {text.slice(idx + query.length)}
      </>
    );
  };

  return (
    <div className="cv-field">
      {label && (
        <label className="cv-label" htmlFor={id}>
          {label}
        </label>
      )}
      {hint && (
        <span className="cv-field-hint" style={{ marginBottom: 4 }}>
          {hint}
        </span>
      )}
      <div className="autocomplete-wrapper" ref={wrapperRef}>
        <input
          id={id}
          type="text"
          className="cv-input autocomplete-input"
          value={inputValue}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (inputValue && filtered.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
        />
        {isOpen && (
          <ul className="autocomplete-list">
            {filtered.map((s, i) => (
              <li
                key={s}
                className={`autocomplete-item ${i === activeIdx ? 'autocomplete-item--active' : ''}`}
                onClick={() => select(s)}
                onMouseEnter={() => setActiveIdx(i)}
              >
                {highlight(s, inputValue)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const normalizeSkillItem = (item) => {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    return trimmed ? { name: trimmed, importance_weight: 3, is_required: true } : null;
  }
  if (item && typeof item === 'object') {
    const name = String(item.name || item.skill || item.skill_name || '').trim();
    if (!name) return null;
    const rawWeight = Number(item.importance_weight ?? item.weight ?? 3);
    const importance_weight = Number.isFinite(rawWeight)
      ? Math.min(5, Math.max(1, Math.round(rawWeight)))
      : 3;
    const is_required =
      item.is_required !== undefined
        ? Boolean(item.is_required)
        : item.isRequired !== undefined
        ? Boolean(item.isRequired)
        : true;
    return { name, importance_weight, is_required };
  }
  return null;
};

const parseSkills = (data) => {
  if (Array.isArray(data?.skills)) {
    return data.skills.map(normalizeSkillItem).filter(Boolean);
  }
  if (typeof data?.skills === 'string' && data.skills.trim()) {
    return data.skills
      .split(',')
      .map((s) => normalizeSkillItem(s))
      .filter(Boolean);
  }
  return [];
};

const parseQualifications = (data) => {
  if (data?.qualifications) {
    return Array.isArray(data.qualifications)
      ? data.qualifications.join('\n')
      : String(data.qualifications);
  }
  if (data?.requirements) {
    return Array.isArray(data.requirements)
      ? data.requirements.join('\n')
      : String(data.requirements);
  }
  return '';
};

const parseResponsibilities = (data) => {
  if (Array.isArray(data?.responsibilities) && data.responsibilities.length > 0) {
    return data.responsibilities;
  }
  return [''];
};

const parseSalary = (data) => {
  let min = data?.salaryMin ? String(data.salaryMin) : '';
  let max = data?.salaryMax ? String(data.salaryMax) : '';
  if (!min && !max && data?.salaryRange) {
    const matches = String(data.salaryRange).match(/\d[\d,]*/g);
    if (matches && matches.length >= 2) {
      min = matches[0].replace(/,/g, '');
      max = matches[1].replace(/,/g, '');
    } else if (matches && matches.length === 1) {
      min = matches[0].replace(/,/g, '');
    }
  }
  return { min, max };
};

const parseWorkMode = (data) => {
  const val = String(data?.workMode || data?.employmentType || '').toLowerCase();
  if (val.includes('hybrid')) return 'hybrid';
  if (val.includes('onsite') || val.includes('on-site')) return 'onsite';
  if (val.includes('remote')) return 'remote';
  return 'remote';
};

const parseJobType = (data) => {
  const val = String(data?.jobType || data?.employmentType || '').toLowerCase();
  if (val.includes('part-time') || val.includes('part time')) return 'part-time';
  if (val.includes('contract')) return 'contract';
  if (val.includes('intern')) return 'internship';
  return 'full-time';
};

const parseExperienceLevel = (data) => {
  if (data?.experienceLevel) {
    const lvl = String(data.experienceLevel).toLowerCase();
    if (EXPERIENCE_OPTIONS.some((o) => o.value === lvl)) return lvl;
  }
  const text = `${data?.title || ''} ${data?.jobTitle || ''} ${data?.description || ''}`.toLowerCase();
  if (text.includes('lead') || text.includes('principal')) return 'lead';
  if (text.includes('senior') || text.includes('sr.')) return 'senior';
  if (text.includes('junior') || text.includes('jr.')) return 'junior';
  if (text.includes('mid') || text.includes('intermediate')) return 'mid-level';
  return 'senior';
};

const parseMilestones = (data) => {
  if (Array.isArray(data?.milestones) && data.milestones.length > 0) {
    return data.milestones.map((m, i) => ({
      id: m.id || Date.now() + i,
      date: m.date ? String(m.date).slice(0, 10) : '',
      shortlistCount: m.shortlistCount ? String(m.shortlistCount) : '',
    }));
  }
  return [{ id: Date.now(), date: '', shortlistCount: '' }];
};

function CreateVacancyPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showMilestoneModal, setShowMilestoneModal] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { id: routeId } = useParams();
  const [searchParams] = useSearchParams();

  const incomingRaw =
    location.state?.editVacancy ||
    location.state?.vacancy ||
    (location.state?.jobTitle || location.state?.title ? location.state : {});
  const targetId =
    routeId ||
    searchParams.get('id') ||
    searchParams.get('vacancyId') ||
    incomingRaw?.id ||
    incomingRaw?.vacancyCode ||
    incomingRaw?.numericId ||
    null;

  const [editingId, setEditingId] = useState(targetId);

  const initialSalary = parseSalary(incomingRaw);

  /* ── Form state ── */
  const [jobTitle, setJobTitle] = useState(incomingRaw.jobTitle || incomingRaw.title || '');
  const [jobDescription, setJobDescription] = useState(incomingRaw.jobDescription || incomingRaw.description || '');
  const [skills, setSkills] = useState(parseSkills(incomingRaw));
  const [skillNameInput, setSkillNameInput] = useState('');
  const [skillIsRequired, setSkillIsRequired] = useState(true);
  const [skillImportanceWeight, setSkillImportanceWeight] = useState(5);
  const [skillError, setSkillError] = useState('');
  const skillInputRef = useRef(null);

  const [minExperienceYears, setMinExperienceYears] = useState(
    incomingRaw.min_experience_years ?? incomingRaw.minExperienceYears ?? '0'
  );
  const [requiredEducationLevel, setRequiredEducationLevel] = useState(
    incomingRaw.required_education_level || incomingRaw.requiredEducationLevel || 'Bachelor'
  );
  const [requiredEducationField, setRequiredEducationField] = useState(
    incomingRaw.required_education_field || incomingRaw.requiredEducationField || ''
  );
  const [projectRequirements, setProjectRequirements] = useState(
    incomingRaw.project_requirements || incomingRaw.projectRequirements || ''
  );
  const [certificationRequirements, setCertificationRequirements] = useState(
    incomingRaw.certification_requirements || incomingRaw.certificationRequirements || ''
  );

  const [skillWeight, setSkillWeight] = useState(
    incomingRaw.skill_weight ?? incomingRaw.skillWeight ?? 50
  );
  const [educationWeight, setEducationWeight] = useState(
    incomingRaw.education_weight ?? incomingRaw.educationWeight ?? 20
  );
  const [experienceWeight, setExperienceWeight] = useState(
    incomingRaw.experience_weight ?? incomingRaw.experienceWeight ?? 20
  );
  const [projectWeight, setProjectWeight] = useState(
    incomingRaw.project_weight ?? incomingRaw.projectWeight ?? 10
  );

  const [qualifications, setQualifications] = useState(parseQualifications(incomingRaw));
  const [experienceLevel, setExperienceLevel] = useState(parseExperienceLevel(incomingRaw));
  const [requireAssessmentTest, setRequireAssessmentTest] = useState(
    incomingRaw.requireAssessmentTest === true || incomingRaw.requireAssessmentTest === 'yes' ? 'yes' : 'no'
  );
  const [openings, setOpenings] = useState(incomingRaw.openings ? String(incomingRaw.openings) : '1');
  const [salaryMin, setSalaryMin] = useState(initialSalary.min);
  const [salaryMax, setSalaryMax] = useState(initialSalary.max);
  const [deadline, setDeadline] = useState(incomingRaw.deadline ? String(incomingRaw.deadline).slice(0, 10) : '');
  const [shortlistCount, setShortlistCount] = useState(incomingRaw.shortlistCount ? String(incomingRaw.shortlistCount) : '');
  const [milestones, setMilestones] = useState(parseMilestones(incomingRaw));
  const [category, setCategory] = useState(incomingRaw.category || incomingRaw.department || '');
  const [workMode, setWorkMode] = useState(parseWorkMode(incomingRaw));
  const [jobType, setJobType] = useState(parseJobType(incomingRaw));
  const [selectedLocation, setSelectedLocation] = useState(incomingRaw.selectedLocation || incomingRaw.location || '');
  const [responsibilities, setResponsibilities] = useState(parseResponsibilities(incomingRaw));

  const applyVacancyData = (v) => {
    if (!v) return;
    setJobTitle(v.jobTitle || v.title || '');
    setJobDescription(v.jobDescription || v.description || '');
    setSkills(parseSkills(v));
    setMinExperienceYears(v.min_experience_years ?? v.minExperienceYears ?? '0');
    setRequiredEducationLevel(v.required_education_level || v.requiredEducationLevel || 'Bachelor');
    setRequiredEducationField(v.required_education_field || v.requiredEducationField || '');
    setProjectRequirements(v.project_requirements || v.projectRequirements || '');
    setCertificationRequirements(v.certification_requirements || v.certificationRequirements || '');
    setSkillWeight(v.skill_weight ?? v.skillWeight ?? 50);
    setEducationWeight(v.education_weight ?? v.educationWeight ?? 20);
    setExperienceWeight(v.experience_weight ?? v.experienceWeight ?? 20);
    setProjectWeight(v.project_weight ?? v.projectWeight ?? 10);
    setQualifications(parseQualifications(v));
    setExperienceLevel(parseExperienceLevel(v));
    setRequireAssessmentTest(
      v.requireAssessmentTest === true || v.requireAssessmentTest === 'yes' ? 'yes' : 'no'
    );
    setOpenings(v.openings ? String(v.openings) : '1');
    const { min, max } = parseSalary(v);
    setSalaryMin(min);
    setSalaryMax(max);
    setDeadline(v.deadline ? String(v.deadline).slice(0, 10) : '');
    setShortlistCount(v.shortlistCount ? String(v.shortlistCount) : '');
    setMilestones(parseMilestones(v));
    setCategory(v.category || v.department || '');
    setWorkMode(parseWorkMode(v));
    setJobType(parseJobType(v));
    setSelectedLocation(v.selectedLocation || v.location || '');
    setResponsibilities(parseResponsibilities(v));
  };

  useEffect(() => {
    const inc =
      location.state?.editVacancy ||
      location.state?.vacancy ||
      (location.state?.jobTitle || location.state?.title ? location.state : null);
    const resolvedId =
      routeId ||
      searchParams.get('id') ||
      searchParams.get('vacancyId') ||
      inc?.id ||
      inc?.vacancyCode ||
      inc?.numericId ||
      null;

    if (resolvedId) {
      setEditingId((prev) => (resolvedId !== prev ? resolvedId : prev));
    }

    if (inc && (inc.title || inc.jobTitle)) {
      applyVacancyData(inc);
      return;
    }

    if (resolvedId) {
      let isMounted = true;
      const fetchDetail = async () => {
        try {
          const res = await getVacancyById(resolvedId);
          if (isMounted && res?.vacancy) {
            applyVacancyData(res.vacancy);
            return;
          }
        } catch (e) {
          const mock = VACANCIES.find(
            (item) => item.id === resolvedId || String(item.numericId) === String(resolvedId)
          );
          if (isMounted && mock) {
            applyVacancyData(mock);
          }
        }
      };
      fetchDetail();
      return () => {
        isMounted = false;
      };
    }
  }, [location.state, location.search, routeId, searchParams]);

  /* ── Autosave timer ── */
  const [lastEdited, setLastEdited] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    setLastEdited(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setLastEdited((p) => p + 1), 60000);
    return () => clearInterval(timerRef.current);
  }, [
    jobTitle,
    jobDescription,
    skills,
    minExperienceYears,
    requiredEducationLevel,
    requiredEducationField,
    projectRequirements,
    certificationRequirements,
    skillWeight,
    educationWeight,
    experienceWeight,
    projectWeight,
    qualifications,
    experienceLevel,
    openings,
    salaryMin,
    salaryMax,
    deadline,
    shortlistCount,
    milestones,
    category,
    workMode,
    jobType,
    selectedLocation,
    responsibilities,
  ]);

  useEffect(() => {
    if (!showMilestoneModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowMilestoneModal(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [showMilestoneModal]);

  const addResponsibility = () => setResponsibilities([...responsibilities, '']);
  const removeResponsibility = (idx) => {
    const updated = responsibilities.filter((_, i) => i !== idx);
    setResponsibilities(updated.length ? updated : ['']);
  };
  const updateResponsibility = (idx, value) => {
    const updated = [...responsibilities];
    updated[idx] = value;
    setResponsibilities(updated);
  };

  const completedMilestones = milestones.filter((m) => m.date && m.shortlistCount);

  const addMilestone = () =>
    setMilestones([...milestones, { id: Date.now(), date: '', shortlistCount: '' }]);
  const removeMilestone = (id) =>
    setMilestones(milestones.filter((m) => m.id !== id));
  const updateMilestone = (id, field, value) =>
    setMilestones(milestones.map((m) => (m.id === id ? { ...m, [field]: value } : m)));

  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const parsedSkillWeight = Number(skillWeight) || 0;
  const parsedEducationWeight = Number(educationWeight) || 0;
  const parsedExperienceWeight = Number(experienceWeight) || 0;
  const parsedProjectWeight = Number(projectWeight) || 0;
  const totalWeight =
    parsedSkillWeight +
    parsedEducationWeight +
    parsedExperienceWeight +
    parsedProjectWeight;
  const isWeightValid = Math.abs(totalWeight - 100) < 0.01;

  const handleQuickAddSkillChip = (chipName) => {
    setSkillNameInput(chipName);
    setSkillError('');
    if (skillInputRef.current) {
      skillInputRef.current.focus();
    }
  };

  const handleAddSkill = () => {
    const trimmed = skillNameInput.trim();
    if (!trimmed) {
      setSkillError('Please enter a skill name.');
      return;
    }
    const isDuplicate = skills.some(
      (s) => s.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setSkillError(`"${trimmed}" is already in the skills list.`);
      return;
    }
    setSkills((prev) => [
      ...prev,
      {
        name: trimmed,
        importance_weight: Number(skillImportanceWeight) || 3,
        is_required: Boolean(skillIsRequired),
      },
    ]);
    setSkillNameInput('');
    setSkillError('');
    setFormError('');
  };

  const handleSkillInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddSkill();
    }
  };

  const handleRemoveSkill = (skillName) => {
    setSkills((prev) => prev.filter((s) => s.name !== skillName));
  };

  const buildVacancyPayload = (statusOverride = 'published') => ({
    title: jobTitle.trim(),
    description: jobDescription.trim(),
    min_experience_years: Number(minExperienceYears) || 0,
    required_education_level: requiredEducationLevel,
    required_education_field: requiredEducationField.trim(),
    project_requirements: projectRequirements.trim(),
    certification_requirements: certificationRequirements.trim(),
    skill_weight: parsedSkillWeight,
    education_weight: parsedEducationWeight,
    experience_weight: parsedExperienceWeight,
    project_weight: parsedProjectWeight,
    skills: skills.map((s) => ({
      name: s.name,
      importance_weight: Number(s.importance_weight),
      is_required: Boolean(s.is_required),
    })),
    jobTitle: jobTitle.trim(),
    jobDescription: jobDescription.trim(),
    qualifications,
    experienceLevel,
    requireAssessmentTest,
    openings,
    salaryMin,
    salaryMax,
    deadline,
    shortlistCount,
    milestones: completedMilestones,
    category,
    workMode,
    jobType,
    selectedLocation,
    responsibilities: responsibilities.filter(Boolean),
    status: statusOverride,
  });

  const formatTime = (mins) => {
    if (mins === 0) return 'Just now';
    if (mins === 1) return '1 minute ago';
    return `${mins} minutes ago`;
  };

  const handleDiscardChanges = () => {
    if (window.confirm('Are you sure you want to discard your changes?')) {
      if (editingId) {
        navigate(`/recruiter/vacancies/${editingId}`);
      } else {
        navigate('/recruiter/vacancies');
      }
    }
  };

  const handleSaveDraft = async () => {
    setFormError('');
    if (!jobTitle.trim()) {
      setFormError('Please enter a job title before saving as draft.');
      return;
    }
    setIsSaving(true);
    try {
      const payload = buildVacancyPayload('draft');

      let savedVacancy = null;
      if (editingId) {
        try {
          const response = await updateVacancy(editingId, payload);
          savedVacancy = response.vacancy || response;
        } catch (updateErr) {
          if (updateErr.response?.status === 404 || String(editingId).startsWith('VAC-')) {
            const response = await createVacancy({ ...payload, vacancyCode: editingId });
            savedVacancy = response.vacancy || response;
          } else {
            throw updateErr;
          }
        }
      } else {
        const response = await createVacancy(payload);
        savedVacancy = response.vacancy || response;
      }

      navigate('/recruiter/vacancy-preview', {
        state: {
          ...payload,
          id: savedVacancy?.id || savedVacancy?.vacancyCode || savedVacancy?.numericId || editingId,
          vacancyCode: savedVacancy?.vacancyCode || editingId,
          isDraftSaved: true,
          isEdit: Boolean(editingId),
          savedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('Failed to save draft:', err);
      setFormError(
        err.response?.data?.message ||
          'Failed to save draft. Please check your network and try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitVacancy = async (e) => {
    if (e) e.preventDefault();
    setFormError('');

    if (!jobTitle.trim()) {
      setFormError('Job title is required before creating the vacancy.');
      return;
    }
    if (!jobDescription.trim()) {
      setFormError('Job description is required before creating the vacancy.');
      return;
    }
    if (skills.length === 0) {
      setFormError('Please add at least one skill in the Skills & Qualifications section.');
      return;
    }
    if (!isWeightValid) {
      setFormError('Criterion scoring weights must sum to exactly 100%.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildVacancyPayload('published');
      let response;
      if (editingId) {
        try {
          response = await updateVacancy(editingId, payload);
        } catch (updateErr) {
          if (updateErr.response?.status === 404 || String(editingId).startsWith('VAC-')) {
            response = await createVacancy({ ...payload, vacancyCode: editingId });
          } else {
            throw updateErr;
          }
        }
      } else {
        response = await createVacancy(payload);
      }

      const created = response?.vacancy || response?.data?.vacancy || response?.data || response;
      const targetVacancyId =
        created?.id || created?.vacancyCode || created?.numericId || editingId;

      if (targetVacancyId) {
        navigate(`/recruiter/vacancies/${targetVacancyId}`);
      } else {
        navigate('/recruiter/vacancies');
      }
    } catch (err) {
      console.error('Failed to submit vacancy:', err);
      setFormError(
        err.response?.data?.message ||
          'Failed to create vacancy. Please review your inputs and try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePreviewVacancy = () => {
    navigate('/recruiter/vacancy-preview', {
      state: {
        ...buildVacancyPayload('draft'),
        id: editingId,
        vacancyCode: editingId,
        isEdit: Boolean(editingId),
      },
    });
  };

  return (
    <div className="create-vacancy cv-shell">
      <RecruiterSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="create-vacancy__main">
        <TopBar
          user={{ name: 'Recruiter', role: 'Recruiter Account' }}
          notificationsCount={3}
          breadcrumbItems={[
            { label: 'Recruitment', path: '/recruiter/dashboard' },
            ...(editingId
              ? [
                  { label: 'Vacancy Management', path: '/recruiter/vacancies' },
                  { label: `Edit Vacancy (${editingId})` },
                ]
              : [{ label: 'Create Vacancy' }]),
          ]}
          searchPlaceholder="Search vacancies…"
          onSearch={(q) => console.log('Search:', q)}
          onNotificationClick={() => console.log('Notifications clicked')}
          onHamburgerClick={() => setSidebarOpen(true)}
        />

        {/* ── Page content ── */}
        <main className="cv-content">
          {/* ── Section header ── */}
          <div className="cv-header">
            <div className="cv-header__text">
              <span className="cv-eyebrow">
                {editingId ? `RECRUITMENT PIPELINE · EDITING ${editingId}` : 'RECRUITMENT PIPELINE'}
              </span>
              <h1 className="cv-title">
                {editingId ? 'Edit Job Vacancy' : 'Create New Job Vacancy'}
              </h1>
              <p className="cv-subtitle">
                {editingId
                  ? 'Update your vacancy details, requirements, and settings.'
                  : 'Define your role, requirements, and let Intelli-Audit guide you to the perfect posting.'}
              </p>
            </div>
            <div className="cv-header__actions">
              <button
                type="button"
                className="cv-btn cv-btn--preview"
                onClick={handlePreviewVacancy}
                disabled={isSaving || isSubmitting}
              >
                <Eye size={15} />
                <span>Preview Vacancy</span>
              </button>
            </div>
          </div>

          {/* ── Two-column layout: form + rail ── */}
          <div className="cv-layout">
            {/* ── Left: form cards ── */}
            <div className="cv-form-col">
              {/* Card 1 — Job Foundation */}
              <section className="cv-card">
                <div className="cv-card__header">
                  <div className="cv-card__icon cv-card__icon--gold">
                    <Briefcase size={18} />
                  </div>
                  <div>
                    <h2 className="cv-card__title">Job Foundation</h2>
                    <p className="cv-card__subtitle">Core details about the position</p>
                  </div>
                </div>

                <div className="cv-card__body">
                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-job-title">
                      Job Title
                    </label>
                    <input
                      id="cv-job-title"
                      className="cv-input"
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="e.g. Senior Frontend Engineer"
                    />
                  </div>

                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-job-desc">
                      Job Description
                    </label>
                    <textarea
                      id="cv-job-desc"
                      className="cv-textarea"
                      rows={5}
                      value={jobDescription}
                      onChange={(e) => setJobDescription(e.target.value)}
                      placeholder="Describe the role, responsibilities, and what a typical day looks like…"
                    />
                    <span className="cv-field-hint">
                      Tip: Be specific about daily responsibilities and team structure.
                    </span>
                  </div>

                  <AutocompleteInput
                    id="cv-location"
                    label="Company Location"
                    hint="Fetched from company profile"
                    placeholder="Type a location or select from your offices…"
                    suggestions={LOCATION_SUGGESTIONS}
                    value={selectedLocation}
                    onChange={setSelectedLocation}
                  />

                  <AutocompleteInput
                    id="cv-category"
                    label="Category / Department"
                    placeholder="Type a department or select from suggestions…"
                    suggestions={CATEGORY_SUGGESTIONS}
                    value={category}
                    onChange={setCategory}
                  />

                  <div className="cv-field">
                    <label className="cv-label">Key Responsibilities</label>
                    <span className="cv-field-hint" style={{ marginBottom: 4 }}>
                      Add each responsibility as a separate bullet point
                    </span>
                    <div className="cv-repeater">
                      {responsibilities.map((item, idx) => (
                        <div key={idx} className="cv-repeater-item">
                          <span className="cv-repeater-bullet" aria-hidden="true" />
                          <input
                            type="text"
                            className="cv-input cv-repeater-input"
                            value={item}
                            onChange={(e) => updateResponsibility(idx, e.target.value)}
                            placeholder="e.g. Lead the design and implementation of…"
                          />
                          <button
                            type="button"
                            className="cv-repeater-remove"
                            onClick={() => removeResponsibility(idx)}
                            title="Remove responsibility"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="cv-repeater-add"
                      onClick={addResponsibility}
                    >
                      <Plus size={14} />
                      Add Responsibility
                    </button>
                  </div>
                </div>
              </section>

              {/* Card 1.5 — Job Details */}
              <section className="cv-card">
                <div className="cv-card__header">
                  <div className="cv-card__icon cv-card__icon--gold">
                    <Layers size={18} />
                  </div>
                  <div>
                    <h2 className="cv-card__title">Job Details</h2>
                    <p className="cv-card__subtitle">Work mode, type, and other conditions</p>
                  </div>
                </div>

                <div className="cv-card__body">
                  <div className="cv-field">
                    <label className="cv-label">Work Mode</label>
                    <div className="work-mode-toggle-wrapper">
                      <PillToggleGroup
                        name="work-mode"
                        options={WORK_MODE_OPTIONS}
                        value={workMode}
                        onChange={setWorkMode}
                      />
                    </div>
                  </div>

                  <div className="cv-field">
                    <label className="cv-label">Job Type</label>
                    <div className="job-type-toggle-wrapper">
                      <PillToggleGroup
                        name="job-type"
                        options={JOB_TYPE_OPTIONS}
                        value={jobType}
                        onChange={setJobType}
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Card 2 — Skills & Qualifications */}
              <section className="cv-card">
                <div className="cv-card__header">
                  <div className="cv-card__icon cv-card__icon--info">
                    <Tag size={18} />
                  </div>
                  <div>
                    <h2 className="cv-card__title">Skills &amp; Qualifications</h2>
                    <p className="cv-card__subtitle">
                      Define weighted technical &amp; soft skills for candidate ranking
                    </p>
                  </div>
                </div>

                <div className="cv-card__body">
                  {/* Quick Add common skill suggestion chips */}
                  <div className="cv-field">
                    <label className="cv-label">Quick Add Common Skills</label>
                    <div className="cv-quick-chips" role="group" aria-label="Quick add common skills">
                      {COMMON_SKILL_SUGGESTIONS.map((chip) => {
                        const alreadyAdded = skills.some(
                          (s) => s.name.toLowerCase() === chip.toLowerCase()
                        );
                        return (
                          <button
                            key={chip}
                            type="button"
                            className={`cv-quick-chip ${alreadyAdded ? 'cv-quick-chip--added' : ''}`}
                            onClick={() => handleQuickAddSkillChip(chip)}
                          >
                            <Plus size={12} />
                            <span>{chip}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Inline skill builder row */}
                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-skill-name-input">
                      Add Skill Requirement
                    </label>
                    <div className="cv-skill-builder">
                      <input
                        ref={skillInputRef}
                        id="cv-skill-name-input"
                        type="text"
                        className="cv-input cv-skill-builder__name"
                        value={skillNameInput}
                        onChange={(e) => {
                          setSkillNameInput(e.target.value);
                          if (skillError) setSkillError('');
                        }}
                        onKeyDown={handleSkillInputKeyDown}
                        placeholder="e.g., React.js, Python, Docker…"
                      />
                      <select
                        aria-label="Skill type"
                        className="cv-input cv-select cv-skill-builder__type"
                        value={skillIsRequired ? 'required' : 'preferred'}
                        onChange={(e) => setSkillIsRequired(e.target.value === 'required')}
                      >
                        <option value="required">Required</option>
                        <option value="preferred">Preferred</option>
                      </select>
                      <select
                        aria-label="Importance weight"
                        className="cv-input cv-select cv-skill-builder__weight"
                        value={skillImportanceWeight}
                        onChange={(e) => setSkillImportanceWeight(Number(e.target.value))}
                      >
                        {IMPORTANCE_WEIGHT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="cv-btn cv-btn--preview cv-skill-builder__add"
                        onClick={handleAddSkill}
                      >
                        <Plus size={15} />
                        <span>Add Skill</span>
                      </button>
                    </div>
                    {skillError && (
                      <div className="cv-inline-alert cv-inline-alert--compact" role="alert">
                        <AlertCircle size={15} />
                        <span>{skillError}</span>
                      </div>
                    )}
                    <span className="cv-field-hint">
                      Set importance weights from 1 (Nice to have) to 5 (Critical). Duplicates are prevented.
                    </span>
                  </div>

                  {/* Dynamic skills list/table */}
                  <div className="cv-field">
                    <div className="cv-skills-table-header">
                      <span className="cv-label">
                        Configured Skills ({skills.length})
                      </span>
                    </div>
                    {skills.length === 0 ? (
                      <div className="cv-skills-empty">
                        No skills added yet. Click a suggestion above or type a skill and click Add Skill.
                      </div>
                    ) : (
                      <div className="cv-skills-table-wrap">
                        <table className="cv-skills-table">
                          <thead>
                            <tr>
                              <th>Skill Name</th>
                              <th>Type</th>
                              <th>Importance Weight</th>
                              <th aria-label="Remove skill" />
                            </tr>
                          </thead>
                          <tbody>
                            {skills.map((skill) => (
                              <tr key={skill.name}>
                                <td className="cv-skills-table__name">{skill.name}</td>
                                <td>
                                  <span
                                    className={`cv-skill-badge ${
                                      skill.is_required
                                        ? 'cv-skill-badge--required'
                                        : 'cv-skill-badge--preferred'
                                    }`}
                                  >
                                    {skill.is_required ? 'Required' : 'Preferred'}
                                  </span>
                                </td>
                                <td>
                                  <span className="cv-skill-weight-pill">
                                    Weight: {skill.importance_weight} / 5
                                  </span>
                                </td>
                                <td className="cv-skills-table__action">
                                  <button
                                    type="button"
                                    className="cv-skill-remove-btn"
                                    onClick={() => handleRemoveSkill(skill.name)}
                                    aria-label={`Remove ${skill.name}`}
                                    title={`Remove ${skill.name}`}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="cv-field">
                    <label className="cv-label">Require Assessment Test?</label>
                    <div className="assessment-toggle-wrapper">
                      <PillToggleGroup
                        name="assessment-test"
                        options={ASSESSMENT_OPTIONS}
                        value={requireAssessmentTest}
                        onChange={setRequireAssessmentTest}
                      />
                    </div>
                  </div>

                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-qualifications">
                      Minimum Qualifications
                    </label>
                    <textarea
                      id="cv-qualifications"
                      className="cv-textarea"
                      rows={4}
                      value={qualifications}
                      onChange={(e) => setQualifications(e.target.value)}
                      placeholder="e.g. Bachelor's degree in CS, 3+ years experience…"
                    />
                  </div>
                </div>
              </section>

              {/* Card 3 — Experience, Education & Project/Certification Requirements */}
              <section className="cv-card">
                <div className="cv-card__header">
                  <div className="cv-card__icon cv-card__icon--gold">
                    <GraduationCap size={18} />
                  </div>
                  <div>
                    <h2 className="cv-card__title">
                      Experience, Education &amp; Project/Certification Requirements
                    </h2>
                    <p className="cv-card__subtitle">
                      Structured criteria used by the AI ranking engine
                    </p>
                  </div>
                </div>

                <div className="cv-card__body">
                  <div className="cv-grid-2">
                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-min-exp-years">
                        Minimum Experience (Years)
                      </label>
                      <input
                        id="cv-min-exp-years"
                        type="number"
                        min="0"
                        step="0.5"
                        className="cv-input"
                        value={minExperienceYears}
                        onChange={(e) => setMinExperienceYears(e.target.value)}
                        placeholder="e.g. 3"
                      />
                      <span className="cv-field-hint">Set 0 for fresh graduates</span>
                    </div>

                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-req-edu-level">
                        Required Education Level
                      </label>
                      <select
                        id="cv-req-edu-level"
                        className="cv-input cv-select"
                        value={requiredEducationLevel}
                        onChange={(e) => setRequiredEducationLevel(e.target.value)}
                      >
                        {EDUCATION_LEVEL_OPTIONS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-req-edu-field">
                      Required Education Field
                    </label>
                    <input
                      id="cv-req-edu-field"
                      type="text"
                      className="cv-input"
                      value={requiredEducationField}
                      onChange={(e) => setRequiredEducationField(e.target.value)}
                      placeholder="e.g., Computer Science"
                    />
                  </div>

                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-project-reqs">
                      Project Requirements
                    </label>
                    <input
                      id="cv-project-reqs"
                      type="text"
                      className="cv-input"
                      value={projectRequirements}
                      onChange={(e) => setProjectRequirements(e.target.value)}
                      placeholder="e.g., Microservices, REST APIs, Payment Gateway"
                    />
                    <span className="cv-field-hint">
                      Comma-separated keywords for relevant project experience.
                    </span>
                  </div>

                  <div className="cv-field">
                    <label className="cv-label" htmlFor="cv-cert-reqs">
                      Certification Requirements
                    </label>
                    <input
                      id="cv-cert-reqs"
                      type="text"
                      className="cv-input"
                      value={certificationRequirements}
                      onChange={(e) => setCertificationRequirements(e.target.value)}
                      placeholder="e.g., AWS Certified, Scrum Master, CKA"
                    />
                    <span className="cv-field-hint">
                      Comma-separated certifications expected or preferred for this role.
                    </span>
                  </div>
                </div>
              </section>

              {/* Card 4 — Configurable Criterion Scoring Weights */}
              <section className="cv-card">
                <div className="cv-card__header cv-card__header--between">
                  <div className="cv-card__header-left">
                    <div className="cv-card__icon cv-card__icon--info">
                      <Sliders size={18} />
                    </div>
                    <div>
                      <h2 className="cv-card__title">Configurable Criterion Scoring Weights</h2>
                      <p className="cv-card__subtitle">
                        Control how candidate scores are weighted (must total 100%)
                      </p>
                    </div>
                  </div>
                  <div
                    className={`cv-weight-total-badge ${
                      isWeightValid ? 'cv-weight-total-badge--valid' : 'cv-weight-total-badge--invalid'
                    }`}
                    role="status"
                    aria-live="polite"
                  >
                    <span>Total: {Number(totalWeight.toFixed(2))}%</span>
                    <span className="cv-weight-total-badge__sep">·</span>
                    <span>
                      {isWeightValid ? '✓ Valid' : '✗ Must Equal 100%'}
                    </span>
                  </div>
                </div>

                <div className="cv-card__body">
                  <div className="cv-weights-grid">
                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-weight-skills">
                        Skill Weight (%)
                      </label>
                      <div className="cv-weight-input-wrap">
                        <input
                          id="cv-weight-skills"
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          className="cv-input cv-input--pct"
                          value={skillWeight}
                          onChange={(e) => setSkillWeight(e.target.value)}
                        />
                        <span className="cv-weight-suffix">%</span>
                      </div>
                    </div>

                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-weight-education">
                        Education Weight (%)
                      </label>
                      <div className="cv-weight-input-wrap">
                        <input
                          id="cv-weight-education"
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          className="cv-input cv-input--pct"
                          value={educationWeight}
                          onChange={(e) => setEducationWeight(e.target.value)}
                        />
                        <span className="cv-weight-suffix">%</span>
                      </div>
                    </div>

                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-weight-experience">
                        Experience Weight (%)
                      </label>
                      <div className="cv-weight-input-wrap">
                        <input
                          id="cv-weight-experience"
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          className="cv-input cv-input--pct"
                          value={experienceWeight}
                          onChange={(e) => setExperienceWeight(e.target.value)}
                        />
                        <span className="cv-weight-suffix">%</span>
                      </div>
                    </div>

                    <div className="cv-field">
                      <label className="cv-label" htmlFor="cv-weight-project">
                        Project Weight (%)
                      </label>
                      <div className="cv-weight-input-wrap">
                        <input
                          id="cv-weight-project"
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          className="cv-input cv-input--pct"
                          value={projectWeight}
                          onChange={(e) => setProjectWeight(e.target.value)}
                        />
                        <span className="cv-weight-suffix">%</span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <button
                type="button"
                className="cv-schedule-btn"
                onClick={() => navigate('/recruiter/interviews')}
              >
                <Calendar size={16} />
                Schedule Interview Panels &amp; Time Slots
                <ChevronRight size={14} />
              </button>
            </div>

            {/* ── Right: rail ── */}
            <aside className="cv-rail">
              {/* Vacancy Metrics */}
              <section className="cv-card cv-rail-card">
                <h3 className="cv-rail-heading">Vacancy Metrics</h3>

                <div className="cv-field">
                  <label className="cv-label">Experience Level</label>
                  <PillToggleGroup
                    name="experience-level"
                    options={EXPERIENCE_OPTIONS}
                    value={experienceLevel}
                    onChange={setExperienceLevel}
                  />
                </div>

                <div className="cv-field">
                  <label className="cv-label" htmlFor="cv-openings">
                    Number of Openings
                  </label>
                  <input
                    id="cv-openings"
                    className="cv-input"
                    type="number"
                    min="1"
                    value={openings}
                    onChange={(e) => setOpenings(e.target.value)}
                  />
                </div>

                <div className="cv-field">
                  <label className="cv-label">Salary Range</label>
                  <div className="cv-salary-row">
                    <div className="cv-salary-field">
                      <span className="cv-salary-prefix">$</span>
                      <input
                        id="cv-salary-min"
                        className="cv-input cv-input--salary"
                        type="number"
                        min="0"
                        placeholder="Min"
                        value={salaryMin}
                        onChange={(e) => setSalaryMin(e.target.value)}
                      />
                    </div>
                    <span className="cv-salary-separator">–</span>
                    <div className="cv-salary-field">
                      <span className="cv-salary-prefix">$</span>
                      <input
                        id="cv-salary-max"
                        className="cv-input cv-input--salary"
                        type="number"
                        min="0"
                        placeholder="Max"
                        value={salaryMax}
                        onChange={(e) => setSalaryMax(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="cv-field">
                  <label className="cv-label" htmlFor="cv-deadline">
                    Application Deadline
                  </label>
                  <CalendarPicker
                    value={deadline}
                    onChange={setDeadline}
                    placeholder="Select a deadline"
                    minDate={new Date().toISOString().slice(0, 10)}
                  />
                </div>

                <div className="cv-field">
                  <label className="cv-label" htmlFor="cv-shortlist-count">
                    Number of Candidates to Shortlist
                  </label>
                  <input
                    id="cv-shortlist-count"
                    className="cv-input"
                    type="number"
                    min="1"
                    value={shortlistCount}
                    onChange={(e) => setShortlistCount(e.target.value)}
                  />
                </div>

                <div className="cv-field">
                  <label className="cv-label">In-Between Shortlisting</label>
                  <span className="cv-field-hint" style={{ marginBottom: 4 }}>
                    Optional: shortlist candidates on chosen dates before the application deadline.
                  </span>
                  <button
                    type="button"
                    className="cv-milestone-trigger"
                    onClick={() => setShowMilestoneModal(true)}
                  >
                    <Calendar size={14} />
                    {completedMilestones.length > 0
                      ? `Manage Milestones (${completedMilestones.length} set)`
                      : 'Add Milestone'}
                  </button>
                </div>
              </section>

              {/* Intelli-Audit Insight */}
              <InsightPanel className="cv-insight-card">
                <p className="cv-insight-text">
                  Your description strongly matches the profile for{' '}
                  <strong>Senior Frontend Engineers</strong>. Market data suggests a competitive salary range of{' '}
                  <strong>$120,000 – $165,000</strong> for this role.
                </p>
                <ProgressBar label="Clarity Score" value={84} />
                <a href="#optimization" className="cv-insight-link" onClick={(e) => e.preventDefault()}>
                  See Optimization Tips <ChevronRight size={14} />
                </a>
              </InsightPanel>

              {/* Status note */}
              <div className="cv-status-note">
                <Info size={16} className="cv-status-note__icon" />
                <p className="cv-status-note__text">
                  This vacancy is currently a <strong>Draft</strong>. It will not be visible to
                  candidates until it is published.
                </p>
              </div>
            </aside>
          </div>

          {formError && (
            <div className="cv-inline-alert" role="alert">
              <AlertCircle size={18} />
              <span>{formError}</span>
            </div>
          )}

          {/* ── Footer action bar ── */}
          <footer className="cv-footer">
            <div className="cv-footer__left">
              <span className="cv-autosave">
                <span className="cv-autosave__dot" />
                Auto-save enabled · Last edited {formatTime(lastEdited)}
              </span>
            </div>
            <div className="cv-footer__right">
              <button
                type="button"
                className="cv-btn cv-btn--discard"
                onClick={handleDiscardChanges}
                disabled={isSaving || isSubmitting}
              >
                <RotateCcw size={15} />
                <span>Discard Changes</span>
              </button>
              <button
                type="button"
                className="cv-btn cv-btn--draft"
                onClick={handleSaveDraft}
                disabled={isSaving || isSubmitting}
              >
                <Save size={15} />
                <span>{isSaving ? 'Saving Draft…' : 'Save Draft'}</span>
              </button>
              <button
                type="button"
                className="cv-btn cv-btn--preview"
                onClick={handlePreviewVacancy}
                disabled={isSaving || isSubmitting}
              >
                <Eye size={15} />
                <span>Preview Vacancy</span>
              </button>
              <button
                type="button"
                className="cv-btn cv-btn--submit"
                onClick={handleSubmitVacancy}
                disabled={isSubmitting || isSaving || !isWeightValid}
              >
                {isSubmitting ? <Check size={15} /> : <Send size={15} />}
                <span>
                  {isSubmitting
                    ? 'Submitting…'
                    : editingId
                    ? 'Update Vacancy'
                    : 'Create Vacancy'}
                </span>
              </button>
            </div>
          </footer>
        </main>
      </div>

      {showMilestoneModal && (
        <div className="cv-mm-overlay" onClick={() => setShowMilestoneModal(false)}>
          <div
            className="cv-mm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cv-mm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cv-mm-header">
              <div className="cv-mm-header__left">
                <div className="cv-mm-header__icon">
                  <CalendarRange size={18} />
                </div>
                <div className="cv-mm-header__text">
                  <h2 className="cv-mm-title" id="cv-mm-title">
                    In-Between Shortlisting Milestones
                  </h2>
                  <p className="cv-mm-subtitle">
                    Set intermediate dates before the application deadline where a set number of
                    candidates will be shortlisted.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="cv-mm-close"
                onClick={() => setShowMilestoneModal(false)}
                aria-label="Close milestones modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="cv-mm-list">
              {milestones.map((m, idx) => (
                <div key={m.id} className="cv-mm-row">
                  <span className="cv-mm-index">{idx + 1}</span>
                  <div className="cv-mm-field">
                    <label className="cv-mm-label">Date</label>
                    <CalendarPicker
                      value={m.date}
                      onChange={(v) => updateMilestone(m.id, 'date', v)}
                      placeholder="Select a date"
                      minDate={new Date().toISOString().slice(0, 10)}
                      maxDate={deadline || undefined}
                    />
                  </div>
                  <div className="cv-mm-field">
                    <label className="cv-mm-label">Shortlist Count</label>
                    <input
                      type="number"
                      min="1"
                      className="cv-mm-input"
                      placeholder="e.g. 15"
                      value={m.shortlistCount}
                      onChange={(e) => updateMilestone(m.id, 'shortlistCount', e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="cv-mm-remove"
                    onClick={() => removeMilestone(m.id)}
                    title="Remove milestone"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>

            <button type="button" className="cv-mm-add" onClick={addMilestone}>
              <Plus size={14} />
              Add Milestone
            </button>

            <div className="cv-mm-footer">
              <span className="cv-mm-count">
                {milestones.length} milestone{milestones.length !== 1 ? 's' : ''} set
              </span>
              <div className="cv-mm-actions">
                <button
                  type="button"
                  className="cv-mm-btn cv-mm-btn--outline"
                  onClick={() => setShowMilestoneModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cv-mm-btn cv-mm-btn--primary"
                  onClick={() => setShowMilestoneModal(false)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default CreateVacancyPage;
