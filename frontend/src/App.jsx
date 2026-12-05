import { useEffect, useState } from 'react';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Vote, ShieldCheck, Building2, Users, LockKeyhole, Sun, Moon,
  ArrowRight, Menu, X, LayoutDashboard, ClipboardList, UserPlus,
  ChartNoAxesCombined, LogOut, Plus, CheckCircle2, Clock3, Globe2,
  KeyRound, Settings, Trash2, FileText
} from 'lucide-react';
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api';
const api = axios.create({ baseURL: API });

api.interceptors.request.use(config => {
  const token = localStorage.getItem('vs_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const fade = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45 } }
};

// Reusable components are kept outside App so typing does not lose focus.
function Field({ label, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} required />
    </label>
  );
}

function Card({ children, className = '' }) {
  return <div className={`card ${className}`}>{children}</div>;
}

function Header({ title, sub, action }) {
  return (
    <div className="page-head">
      <div>
        <small className="kicker">VOTESPHERE WORKSPACE</small>
        <h2>{title}</h2>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}

function ElectionList({ items, onSelect }) {
  if (!items.length) {
    return <Card><p>No elections created yet.</p></Card>;
  }

  return (
    <div className="grid two">
      {items.map(election => (
        <Card key={election.id} className="election">
          <div className="row-between">
            <span className="pill">{election.status}</span>
            <Clock3 size={18} />
          </div>
          <h3>{election.title}</h3>
          <p>{election.description || 'No description provided'}</p>
          <small>
            {election.starts_at
              ? new Date(election.starts_at).toLocaleString()
              : 'Start date not set'}
          </small>
          <button className="btn ghost small" onClick={() => onSelect(election)}>
            Open election <ArrowRight size={15} />
          </button>
        </Card>
      ))}
    </div>
  );
}

export default function App() {
  const [dark, setDark] = useState(true);
  const [page, setPage] = useState('home');
  const [user, setUser] = useState(() =>
    JSON.parse(localStorage.getItem('vs_user') || 'null')
  );
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [registerRole, setRegisterRole] = useState('voter');

  const [orgForm, setOrgForm] = useState({
    name: '', slug: '', email: '', admin_name: '', password: '',
    phone: '', duty_id_number: '', duty_card: null
  });

  const [roleForm, setRoleForm] = useState({
    name: '', email: '', password: '', role: 'voter',
    organization_code: '', phone: '', voter_id_number: '',
    aadhaar_number: '', party_name: ''
  });

  const [login, setLogin] = useState({ email: '', password: '' });
  const [otp, setOtp] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [devOtp, setDevOtp] = useState('');

  const [elections, setElections] = useState([]);
  const [selected, setSelected] = useState(null);
  const [positions, setPositions] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [voteChoices, setVoteChoices] = useState({});
  const [voteStatus, setVoteStatus] = useState(null);
  const [voteMessage, setVoteMessage] = useState('');
  const [voteLoading, setVoteLoading] = useState(false);
  const [nominations, setNominations] = useState([]);
  const [myNominations, setMyNominations] = useState([]);
  const [results, setResults] = useState(null);
  const [reportElectionId, setReportElectionId] = useState('');
  const [tab, setTab] = useState('dashboard');

  const [eForm, setEForm] = useState({
    title: '', description: '', starts_at: '', ends_at: ''
  });
  const [pForm, setPForm] = useState({ title: '', seats: 1 });
  const [vForm, setVForm] = useState({ name: '', email: '' });
  const [cForm, setCForm] = useState({
    name: '', position_id: '', statement: ''
  });
  const [nForm, setNForm] = useState({
    election_id: '', position_id: '', candidate_name: '', statement: ''
  });

  const notify = message => {
    setToast(message);
    window.setTimeout(() => setToast(''), 4500);
  };

  const go = nextPage => {
    setPage(nextPage);
    setMenu(false);
    setToast('');
  };

  const openRoleRegistration = role => {
    setRegisterRole(role);
    setRoleForm({
      name: '', email: '', password: '', role,
      organization_code: '', phone: '', voter_id_number: '',
      aadhaar_number: '', party_name: ''
    });
    go('role-register');
  };

  const refresh = async () => {
    try {
      const response = await api.get('/elections');
      setElections(response.data);

      if (selected) {
        const [positionResponse, candidateResponse] = await Promise.all([
          api.get(`/elections/${selected.id}/positions`),
          api.get(`/elections/${selected.id}/candidates`)
        ]);
        setPositions(positionResponse.data);
        setCandidates(candidateResponse.data);
      }
    } catch (error) {
      console.error('Refresh error:', error);
    }
  };

 useEffect(() => {
  if (user) {
    refresh();

    if (user.role === 'nominator') {
      loadMyNominations();
    }
  }
}, [user]);

 useEffect(() => {
  if (
    tab === 'reports' &&
    user?.role === 'admin' &&
    !reportElectionId &&
    elections.length > 0
  ) {
    setReportElectionId(String(elections[0].id));
  }
}, [tab, user?.role, reportElectionId, elections]);

 useEffect(() => {
  if (tab !== 'reports' || user?.role !== 'admin' || !reportElectionId) {
    return undefined;
  }

  let intervalId;
  let active = true;
  const refreshResults = async () => {
    try {
      const response = await api.get(`/admin/elections/${reportElectionId}/results`);
      if (active) setResults(response.data);
    } catch (error) {
      if (active) {
        notify(error.response?.data?.detail || 'Could not refresh election results');
        window.clearInterval(intervalId);
      }
    }
  };

  refreshResults();
  intervalId = window.setInterval(refreshResults, 5000);

  return () => {
    active = false;
    window.clearInterval(intervalId);
  };
}, [tab, user?.role, reportElectionId]);

  const submitOrg = async event => {
    event.preventDefault();
    if (!orgForm.duty_card) {
      notify('Please upload the Admin Duty ID Card.');
      return;
    }
    setBusy(true);

    try {
      const organizationData = {
        name: orgForm.name,
        slug: orgForm.slug,
        email: orgForm.email,
        admin_name: orgForm.admin_name,
        password: orgForm.password
      };

      const response = await api.post('/organizations/register', organizationData);

      const profileData = new FormData();
      profileData.append('phone', orgForm.phone);
      profileData.append('duty_id_number', orgForm.duty_id_number);
      profileData.append('admin_email', orgForm.email);
      profileData.append('admin_password', orgForm.password);
      profileData.append('duty_card', orgForm.duty_card);

      await api.post(
        `/organizations/${response.data.organization_id}/admin-profile`,
        profileData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );

      notify(`Registration submitted. Organization ID: ${response.data.organization_id}. Waiting for approval.`);
      setOrgForm({
        name: '', slug: '', email: '', admin_name: '', password: '',
        phone: '', duty_id_number: '', duty_card: null
      });
      go('login');
    } catch (error) {
      notify(error.response?.data?.detail || 'Organization registration failed. Check the entered details.');
    } finally {
      setBusy(false);
    }
  };

  const submitRoleRegistration = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        ...roleForm,
        role: registerRole,
        organization_code: roleForm.organization_code.trim().toLowerCase()
      };
      await api.post('/auth/register', payload);
      notify(`${registerRole === 'voter' ? 'Voter' : 'Nominator'} registration successful. You can now sign in.`);
      setLogin({ email: roleForm.email, password: '' });
      go('login');
    } catch (error) {
      notify(error.response?.data?.detail || 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const startLogin = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api.post('/auth/login', login);
      setOtpEmail(login.email);
      setDevOtp(response.data.dev_otp || '');
      setOtp('');
      go('otp');
      notify('OTP generated. Use the development OTP shown here.');
    } catch (error) {
      notify(error.response?.data?.detail || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const verify = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api.post('/auth/verify-otp', {
        email: otpEmail,
        code: otp
      });
      localStorage.setItem('vs_token', response.data.access_token);
      localStorage.setItem('vs_user', JSON.stringify(response.data.user));
      setUser(response.data.user);
      setTab('election-details');
      go('dashboard');

      if (response.data.daily_login_limit) {
        notify(`Login successful. Today: ${response.data.daily_successful_logins}/${response.data.daily_login_limit} successful logins.`);
      } else {
        notify('Admin login successful. Admin has unlimited demo logins.');
      }
    } catch (error) {
      notify(error.response?.data?.detail || 'OTP verification failed');
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('vs_token');
    localStorage.removeItem('vs_user');
    setUser(null);
    setSelected(null);
    setResults(null);
    setElections([]);
    go('home');
    notify('You have signed out');
  };


const selectElection = async election => {
  setSelected(election);
  setVoteStatus(null);
  setVoteChoices({});
  setVoteMessage('');

  if (user.role === 'admin') {
    setTab('elections');
  } else if (user.role === 'nominator') {
    setTab('election-details');
  } else if (user.role === 'voter') {
    setTab('voter-election-details');
  }

  setResults(null);

  try {
    const [positionResponse, candidateResponse] = await Promise.all([
      api.get(`/elections/${election.id}/positions`),
      api.get(`/elections/${election.id}/candidates`)
    ]);

    setPositions(positionResponse.data);
    setCandidates(candidateResponse.data);
    if (user.role === 'voter') {
      await checkVotingStatus(election.id);
    }
  } catch (error) {
    notify(error.response?.data?.detail || 'Could not load election details');
  }
};


  const createElection = async event => {
    event.preventDefault();
    try {
      await api.post('/elections', eForm);
      setEForm({ title: '', description: '', starts_at: '', ends_at: '' });
      await refresh();
      notify('Election created successfully');
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not create election');
    }
  };

  const addPosition = async event => {
    event.preventDefault();
    if (!selected) return;
    try {
      await api.post(`/elections/${selected.id}/positions`, pForm);
      const response = await api.get(`/elections/${selected.id}/positions`);
      setPositions(response.data);
      setPForm({ title: '', seats: 1 });
      notify('Position added');
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not add position');
    }
  };

  const addVoter = async event => {
    event.preventDefault();
    if (!selected) return;
    try {
      await api.post(`/elections/${selected.id}/voters`, vForm);
      setVForm({ name: '', email: '' });
      notify('Eligible voter added');
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not add voter');
    }
  };

  const addCandidate = async event => {
    event.preventDefault();
    if (!selected) return;
    try {
      await api.post(`/elections/${selected.id}/candidates`, {
        ...cForm,
        position_id: Number(cForm.position_id)
      });
      const response = await api.get(`/elections/${selected.id}/candidates`);
      setCandidates(response.data);
      setCForm({ name: '', position_id: '', statement: '' });
      notify('Candidate added');
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not add candidate');
    }
  };

  const submitNomination = async event => {
    event.preventDefault();
    try {
      await api.post('/nominations', {
        ...nForm,
        election_id: Number(nForm.election_id),
        position_id: Number(nForm.position_id)
      });
      setNForm({ election_id: '', position_id: '', candidate_name: '', statement: '' });
      await loadMyNominations();
      notify('Nomination submitted for Admin review');
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not submit nomination');
    }
  };

  const loadNominations = async () => {
    try {
      const response = await api.get('/admin/nominations');
      setNominations(response.data);
    } catch (error) {
      notify(error.response?.data?.detail || 'Could not load nominations');
    }
  };
 const loadMyNominations = async () => {
  try {
    const response = await api.get('/my-nominations');
    setMyNominations(response.data);
  } catch (error) {
    console.log('My nominations error:', error.response?.data);
    console.log('Current user role:', user?.role);

    notify(error.response?.data?.detail || 'Could not load your nominations');
  }
};

const reviewNom = async (id, decision) => {
  try {
    const response = await api.patch(
      `/admin/nominations/${id}`,
      { decision }
    );

    console.log('Review response:', response.data);

    await loadNominations();
    notify(`Nomination ${response.data.status}`);
  } catch (error) {
    console.log('Review error:', error.response?.data);
    notify(error.response?.data?.detail || 'Review failed');
  }
};
  const loadResults = async electionId => {
    if (!electionId) {
      notify('Select an election first');
      return;
    }
    try {
      const response = await api.get(`/admin/elections/${electionId}/results`);
      setResults(response.data);
    } catch (error) {
      notify(error.response?.data?.detail || 'Results are not available yet');
    }
  };

  const navItems = user?.role === 'admin'
    ? [
        ['dashboard', 'Dashboard', LayoutDashboard],
        ['elections', 'Elections', Vote],
        ['nominations', 'Nominations', ClipboardList],
        ['reports', 'Reports & audit', ChartNoAxesCombined]
      ]
    : [['dashboard', 'Dashboard', LayoutDashboard]];

  const home = (
    <>
      <section className="hero">
        <motion.div variants={fade} initial="hidden" animate="show">
          <span className="pill"><i /> MULTI-ORGANIZATION ELECTION PLATFORM</span>
          <h1>Every vote matters.<br /><em>Every voice counts.</em></h1>
          <p className="lead">
            A modern election management platform for colleges, companies,
            clubs and associations. Organize elections with clear workflows,
            protected access and private administration.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => go('register')}>
              Register organization <ArrowRight size={17} />
            </button>
            <button className="btn ghost" onClick={() => go('login')}>Sign in to portal</button>
          </div>
          <div className="trust">
            <span><ShieldCheck /> Security-focused</span>
            <span><Globe2 /> Built for organizations</span>
            <span><LockKeyhole /> Private admin results</span>
          </div>
        </motion.div>

        <motion.div
          className="hero-art"
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8 }}
        >
          <div className="orbit o1" />
          <div className="orbit o2" />
          <div className="hero-panel">
            <div className="panel-top">
              <b>VOTESPHERE</b>
              <span className="live">● DEMO PLATFORM</span>
            </div>
            <div className="big-vote"><Vote size={75} /></div>
            <h3>Your voice. Your choice.</h3>
            <p>One platform. Organized elections.</p>
            <div className="panel-foot">
              <span><ShieldCheck /> Protected access</span>
              <span><CheckCircle2 /> Verified process</span>
            </div>
          </div>
          <div className="float f1"><ShieldCheck /> Secure workflow</div>
          <div className="float f2"><Users /> Multiple organizations</div>
        </motion.div>
      </section>

      <section className="section">
        <div className="section-title">
          <small className="kicker">THE PLATFORM</small>
          <h2>Everything needed to manage an election.</h2>
          <p>Designed around the complete election lifecycle.</p>
        </div>
        <div className="grid four">
          {[
            ['Secure access', 'Password and OTP verification with role-based permissions', LockKeyhole],
            ['Organization spaces', 'Tenant-scoped election management', Building2],
            ['Nominations', 'Candidate submission and review workflows', ClipboardList],
            ['Private results', 'Aggregate results available only to authorized Admins', ChartNoAxesCombined]
          ].map(([title, description, Icon]) => (
            <Card key={title}>
              <div className="icon"><Icon /></div>
              <h3>{title}</h3>
              <p>{description}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="section alt">
        <div className="section-title">
          <small className="kicker">HOW IT WORKS</small>
          <h2>From registration to finalization.</h2>
        </div>
        <div className="grid four">
          {[
            ['01', 'Register', 'Organization submits details for verification.'],
            ['02', 'Configure', 'Admin creates elections, positions and voter lists.'],
            ['03', 'Participate', 'Eligible voters verify and cast a ballot.'],
            ['04', 'Finalize', 'Admin reviews private aggregate results.']
          ].map(([number, title, description]) => (
            <Card key={number}>
              <b className="step">{number}</b>
              <h3>{title}</h3>
              <p>{description}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <small className="kicker">ACCESS YOUR WORKSPACE</small>
          <h2>Three portals. One platform.</h2>
        </div>
        <div className="grid three">
          {[
            ['Organization Admin', 'Manage elections, voter eligibility, nominations and private reports.', Building2, 'admin'],
            ['Voter', 'Check eligibility, review candidates and submit your ballot.', Vote, 'voter'],
            ['Nominator', 'Submit nominations and follow review status.', UserPlus, 'nominator']
          ].map(([title, description, Icon, role]) => (
            <Card key={title}>
              <div className="icon"><Icon /></div>
              <h3>{title}</h3>
              <p>{description}</p>
              <button
                className="text-btn"
                onClick={() => role === 'admin' ? go('register') : openRoleRegistration(role)}
              >
                {role === 'admin' ? 'Register organization' : 'Create account'} <ArrowRight size={15} />
              </button>
              <button className="text-btn" onClick={() => go('login')}>Already registered? Sign in</button>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
const checkVotingStatus = async electionId => {
  try {
    const response = await api.get(
      `/voting/eligibility/${electionId}`
    );
    setVoteStatus(response.data);
    setVoteMessage(
      response.data.already_voted
        ? 'You have already voted. Another submission is restricted.'
        : response.data.eligible
          ? 'You are eligible to vote.'
          : 'You are not eligible for this election.'
    );
  } catch (error) {
    setVoteMessage(
      error.response?.data?.detail || 'Unable to check voting status.'
    );
  }
};

const toggleVoteChoice = (positionId, candidateId, seats) => {
  setVoteChoices(previous => {
    const current = previous[positionId] || [];

    let updated;

    if (current.includes(candidateId)) {
      updated = current.filter(id => id !== candidateId);
    } else {
      if (current.length >= seats) {
        setVoteMessage(`You can select only ${seats} candidate(s) for this position.`);
        return previous;
      }
      updated = [...current, candidateId];
    }

    return { ...previous, [positionId]: updated };
  });

  setVoteMessage('');
};


const submitVote = async () => {
  if (voteStatus?.already_voted) {
    setVoteMessage('You have already voted. Another submission is restricted.');
    return;
  }

  if (!selected?.id) {
    setVoteMessage('Please open an election first.');
    return;
  }

  for (const position of positions) {
  const selectedCandidates = voteChoices[position.id] || [];

  if (selectedCandidates.length > position.seats) {
    setVoteMessage(
      `Please select up to ${position.seats} candidate(s) for ${position.title}.`
    );
    return;
  }
}

const hasAtLeastOneVote = Object.values(voteChoices)
  .some(selected => selected.length > 0);

if (!hasAtLeastOneVote) {
  setVoteMessage('Please select at least one candidate.');
  return;
}

  const confirmed = window.confirm(
    'Are you sure you want to submit your vote?'
  );

  if (!confirmed) return;

  try {
    setVoteLoading(true);
    setVoteMessage('');

    const response = await api.post('/voting/submit', {
      election_id: selected.id,
      choices: voteChoices
    });

    setVoteStatus({
      eligible: true,
      already_voted: true
    });

    setVoteMessage(
      response.data.message || 'Your vote has been submitted successfully.'
    );
  } catch (error) {
    console.error('Vote submission error:', error);
    if (error.response?.status === 409) {
      setVoteStatus({ eligible: true, already_voted: true });
    }
    setVoteMessage(
      error.response?.data?.detail || 'Vote submission failed.'
    );
  } finally {
    setVoteLoading(false);
  }
};


  
  return (
    <div className={dark ? 'app dark' : 'app light'}>
      <header className="topbar">
        <a className="brand" onClick={() => go('home')}>
          <span className="brandmark"><Vote /></span>
          VOTE<span>SPHERE</span>
        </a>

        <nav className={menu ? 'nav open' : 'nav'}>
          {(user
            ? navItems
            : [['home', 'Home'], ['features', 'Features'], ['register', 'Organizations']]
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                if (id === 'elections') setTab('elections');
                go(id === 'features' ? 'home' : id);
              }}
            >
              {Icon && <Icon size={16} />}
              {label}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <button className="icon-btn" onClick={() => setDark(!dark)}>
            {dark ? <Sun /> : <Moon />}
          </button>
          {user ? (
            <button className="btn small ghost" onClick={logout}>
              <LogOut size={15} /> Sign out
            </button>
          ) : (
            <button className="btn small primary" onClick={() => go('login')}>Sign in</button>
          )}
          <button className="icon-btn mobile" onClick={() => setMenu(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <AnimatePresence mode="wait">
        <motion.div
          key={page + (selected?.id || '')}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22 }}
        >
          {page === 'home' && home}

          {page === 'register' && (
            <section className="form-page">
              <Card className="form-card">
                <small className="kicker">ORGANIZATION ONBOARDING</small>
                <h2>Register your organization</h2>
                <p>Applications are reviewed before Admin access is activated.</p>
                <form onSubmit={submitOrg}>
                  <Field
                    label="Organization name"
                    value={orgForm.name}
                    onChange={e => setOrgForm({ ...orgForm, name: e.target.value })}
                    placeholder="Example College"
                  />
                  <Field
                    label="Organization URL slug / code"
                    value={orgForm.slug}
                    onChange={e => setOrgForm({
                      ...orgForm,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')
                    })}
                    placeholder="example-college"
                  />
                  <Field
                    label="Official email"
                    type="email"
                    value={orgForm.email}
                    onChange={e => setOrgForm({ ...orgForm, email: e.target.value })}
                  />
                  <Field
                    label="Admin full name"
                    value={orgForm.admin_name}
                    onChange={e => setOrgForm({ ...orgForm, admin_name: e.target.value })}
                  />
                  <Field
                    label="Admin phone number"
                    type="tel"
                    minLength="10"
                    value={orgForm.phone}
                    onChange={e => setOrgForm({ ...orgForm, phone: e.target.value })}
                  />
                  <Field
                    label="Duty ID number (demo data only)"
                    value={orgForm.duty_id_number}
                    onChange={e => setOrgForm({ ...orgForm, duty_id_number: e.target.value })}
                  />
                  <label className="field">
                    <span>Upload Duty ID Card (JPG, PNG or PDF · max 5 MB)</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf"
                      required
                      onChange={e => setOrgForm({ ...orgForm, duty_card: e.target.files?.[0] || null })}
                    />
                  </label>
                  <Field
                    label="Create password (minimum 10 characters)"
                    type="password"
                    minLength="10"
                    value={orgForm.password}
                    onChange={e => setOrgForm({ ...orgForm, password: e.target.value })}
                  />
                  <button className="btn primary full" disabled={busy}>
                    {busy ? 'Submitting...' : 'Submit for verification'} <ArrowRight size={16} />
                  </button>
                </form>
                <p className="muted center">Use test information only for this college demo.</p>
              </Card>
            </section>
          )}

          {page === 'role-register' && (
            <section className="form-page">
              <Card className="form-card">
                <small className="kicker">ACCOUNT REGISTRATION</small>
                <h2>{registerRole === 'voter' ? 'Voter registration' : 'Nominator registration'}</h2>
                <p>Enter your organization code provided by the organization Admin.</p>

                <div className="actions">
                  <button
                    type="button"
                    className={`btn small ${registerRole === 'voter' ? 'primary' : 'ghost'}`}
                    onClick={() => {
                      setRegisterRole('voter');
                      setRoleForm({ ...roleForm, role: 'voter', voter_id_number: '', aadhaar_number: '', party_name: '' });
                    }}
                  >Voter</button>
                  <button
                    type="button"
                    className={`btn small ${registerRole === 'nominator' ? 'primary' : 'ghost'}`}
                    onClick={() => {
                      setRegisterRole('nominator');
                      setRoleForm({ ...roleForm, role: 'nominator', voter_id_number: '', aadhaar_number: '', party_name: '' });
                    }}
                  >Nominator</button>
                </div>

                <form onSubmit={submitRoleRegistration}>
                  <Field
                    label="Full name"
                    value={roleForm.name}
                    onChange={e => setRoleForm({ ...roleForm, name: e.target.value })}
                  />
                  <Field
                    label="Email address"
                    type="email"
                    value={roleForm.email}
                    onChange={e => setRoleForm({ ...roleForm, email: e.target.value })}
                  />
                  <Field
                    label="Create password (minimum 10 characters)"
                    type="password"
                    minLength="10"
                    value={roleForm.password}
                    onChange={e => setRoleForm({ ...roleForm, password: e.target.value })}
                  />
                  <Field
                    label="Organization code / URL slug"
                    value={roleForm.organization_code}
                    onChange={e => setRoleForm({ ...roleForm, organization_code: e.target.value.toLowerCase().trim() })}
                    placeholder="example-college"
                  />
                  <Field
                    label="Phone number"
                    type="tel"
                    minLength="10"
                    value={roleForm.phone}
                    onChange={e => setRoleForm({ ...roleForm, phone: e.target.value })}
                  />

                  {registerRole === 'voter' ? (
                    <>
                      <Field
                        label="Voter ID number (demo value only)"
                        value={roleForm.voter_id_number}
                        onChange={e => setRoleForm({ ...roleForm, voter_id_number: e.target.value })}
                      />
                      <Field
                        label="Aadhaar number (demo value only)"
                        value={roleForm.aadhaar_number}
                        onChange={e => setRoleForm({ ...roleForm, aadhaar_number: e.target.value })}
                      />
                    </>
                  ) : (
                    <>
                      <Field
                        label="Aadhaar number (demo value only)"
                        value={roleForm.aadhaar_number}
                        onChange={e => setRoleForm({ ...roleForm, aadhaar_number: e.target.value })}
                      />
                      <Field
                        label="Party name"
                        value={roleForm.party_name}
                        onChange={e => setRoleForm({ ...roleForm, party_name: e.target.value })}
                      />
                    </>
                  )}

                  <button className="btn primary full" disabled={busy}>
                    {busy ? 'Creating account...' : 'Create account'} <ArrowRight size={16} />
                  </button>
                </form>
                <p className="muted center">Demo only: enter fake ID numbers, never real identity numbers.</p>
              </Card>
            </section>
          )}

          {page === 'login' && (
            <section className="form-page">
              <Card className="form-card">
                <div className="icon"><LockKeyhole /></div>
                <small className="kicker">SECURE PORTAL ACCESS</small>
                <h2>Welcome back</h2>
                <p>Sign in with your registered email and password.</p>
                <form onSubmit={startLogin}>
                  <Field
                    label="Email address"
                    type="email"
                    value={login.email}
                    onChange={e => setLogin({ ...login, email: e.target.value })}
                  />
                  <Field
                    label="Password"
                    type="password"
                    value={login.password}
                    onChange={e => setLogin({ ...login, password: e.target.value })}
                  />
                  <button className="btn primary full" disabled={busy}>
                    {busy ? 'Please wait...' : 'Continue with OTP'} <ArrowRight size={16} />
                  </button>
                </form>
                <p className="muted center">
                  New organization?{' '}
                  <button className="inline" onClick={() => go('register')}>Register here</button>
                </p>
                <p className="muted center">
                  Voter / Nominator?{' '}
                  <button className="inline" onClick={() => openRoleRegistration('voter')}>Create account</button>
                </p>
              </Card>
            </section>
          )}

          {page === 'otp' && (
            <section className="form-page">
              <Card className="form-card">
                <div className="icon"><KeyRound /></div>
                <small className="kicker">SECOND FACTOR</small>
                <h2>Verify your OTP</h2>
                <p>Enter the six-digit development OTP for {otpEmail}.</p>
                {devOtp && (
                  <div className="dev-code">Development OTP: <b>{devOtp}</b></div>
                )}
                <form onSubmit={verify}>
                  <Field
                    label="Six-digit OTP"
                    inputMode="numeric"
                    maxLength="6"
                    value={otp}
                    onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                  <button className="btn primary full" disabled={busy}>
                    {busy ? 'Verifying...' : 'Verify and sign in'}
                  </button>
                </form>
              </Card>
            </section>
          )}

          {page === 'dashboard' && user && (
            <section className="workspace">
              <aside className="sidebar">
                <div className="side-user">
                  <div className="avatar">{user.name?.[0] || 'U'}</div>
                  <div>
                    <b>{user.name}</b>
                    <small>{user.role} · Org #{user.organization_id}</small>
                  </div>
                </div>
                {navItems.map(([id, label, Icon]) => (
                  <button
                    key={id}
                    className={tab === id ? 'active' : ''}
                    onClick={() => {
                      setTab(id);
                      if (id === 'nominations') loadNominations();
                      if (id === 'reports') setResults(null);
                    }}
                  >
                    <Icon size={17} /> {label}
                  </button>
                ))}
                <button onClick={logout}><LogOut size={17} /> Sign out</button>
              </aside>

              <div className="workspace-main">
                {tab === 'dashboard' && (
                  <>
                    <Header
                      title={`Welcome, ${user.name}`}
                      sub="Your VOTESPHERE election workspace."
                    />
                    <div className="grid three">
                      <Card>
                        <small>YOUR ROLE</small>
                        <h2>{user.role}</h2>
                        <p>Role-based workspace access</p>
                      </Card>
                      <Card>
                        <small>ELECTIONS</small>
                        <h2>{elections.length}</h2>
                        <p>Available in this organization</p>
                      </Card>
                      <Card>
                        <small>ORGANIZATION</small>
                        <h2>#{user.organization_id}</h2>
                        <p>Tenant-specific records</p>
                      </Card>
                    </div>

                    {user.role === 'admin' && (
                      <>
                        <div className="section-title left">
                          <h2>Recent elections</h2>
                          <button className="btn primary small" onClick={() => setTab('elections')}>
                            <Plus size={15} /> Manage elections
                          </button>
                        </div>
                        <ElectionList items={elections} onSelect={selectElection} />
                      </>
                    )}

                    {user.role === 'nominator' && (
                      <Card>
                        <h3>Submit a nomination</h3>
                        <form onSubmit={submitNomination}>
                          <label className="field">
                            <span>Election</span>
                            <select
                              required
                              value={nForm.election_id}
                              onChange={e => setNForm({ ...nForm, election_id: e.target.value, position_id: '' })}
                            >
                              <option value="">Choose election</option>
                              {elections.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
                            </select>
                          </label>
                          <label className="field">
                            <span>Position</span>
                            <select
                              required
                              value={nForm.position_id}
                              onChange={e => setNForm({ ...nForm, position_id: e.target.value })}
                            >
                              <option value="">Choose position</option>
                              {positions.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                            </select>
                          </label>
                          <Field
                            label="Candidate name"
                            value={nForm.candidate_name}
                            onChange={e => setNForm({ ...nForm, candidate_name: e.target.value })}
                          />
                          <Field
                            label="Candidate statement"
                            value={nForm.statement}
                            onChange={e => setNForm({ ...nForm, statement: e.target.value })}
                          />
                          <button className="btn primary">Submit nomination</button>
                        </form>
                      </Card>

                    )}
                    {user.role === 'nominator' && (
  <Card>
    <h3>Available Elections</h3>
    <p>Open an election to view its positions and candidates.</p>
    <ElectionList
      items={elections}
      onSelect={selectElection}
    />
  </Card>
)}
{user.role === 'nominator' && (
  <Card>
    <h3>My Nominations</h3>

    <button
      className="btn ghost"
      type="button"
      onClick={loadMyNominations}
    >
      Refresh Status
    </button>

    {myNominations.length === 0 ? (
      <p>No nominations submitted yet.</p>
    ) : (
      myNominations.map(item => (
        <div className="list-row row-between" key={item.id}>
          <div>
            <strong>{item.candidate_name}</strong>
            <p>{item.statement}</p>
            <p>
              {item.status === 'approved'
                ? 'Admin approved this nomination.'
                : item.status === 'rejected'
                  ? 'Admin rejected this nomination.'
                  : item.status === 'correction_required'
                    ? 'Admin requested a correction.'
                    : 'Waiting for Admin review.'}
            </p>
          </div>

          <span className="pill">
            {item.status || 'pending'}
          </span>
        </div>
      ))
    )}
  </Card>
)}
                    {user.role === 'voter' && (
                      <Card>
                        <h3>Your election access</h3>
                        <p>Election participation is available only when the organization Admin adds your account to the eligible voter list.</p>
                        <ElectionList items={elections} onSelect={selectElection} />
                      </Card>
                    )}
                  </>
                )}

                {tab === 'elections' && user.role === 'admin' && (
                  <>
                    <Header
                      title="Election management"
                      sub="Create elections, configure positions, voters and candidates."
                    />
                    <Card>
                      <h3>Create an election</h3>
                      <form className="form-grid" onSubmit={createElection}>
                        <Field
                          label="Election title"
                          value={eForm.title}
                          onChange={e => setEForm({ ...eForm, title: e.target.value })}
                        />
                        <Field
                          label="Description"
                          value={eForm.description}
                          onChange={e => setEForm({ ...eForm, description: e.target.value })}
                        />
                        <Field
                          label="Voting starts"
                          type="datetime-local"
                          value={eForm.starts_at}
                          onChange={e => setEForm({ ...eForm, starts_at: e.target.value })}
                        />
                        <Field
                          label="Voting ends"
                          type="datetime-local"
                          value={eForm.ends_at}
                          onChange={e => setEForm({ ...eForm, ends_at: e.target.value })}
                        />
                        <button className="btn primary">Create election</button>
                      </form>
                    </Card>

                    <div className="section-title left"><h2>Your elections</h2></div>
                    <ElectionList items={elections} onSelect={selectElection} />

                    {selected && (
                      <Card>
                        <div className="row-between">
                          <div>
                            <small className="kicker">SELECTED ELECTION</small>
                            <h2>{selected.title}</h2>
                            <p>{selected.status}</p>
                          </div>
                          <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
                        </div>

                        <div className="grid three">
                          <div>
                            <h3>Positions</h3>
                            <form onSubmit={addPosition}>
                              <Field
                                label="Position title"
                                value={pForm.title}
                                onChange={e => setPForm({ ...pForm, title: e.target.value })}
                              />
                              <Field
                                label="Seats"
                                type="number"
                                min="1"
                                value={pForm.seats}
                                onChange={e => setPForm({ ...pForm, seats: Number(e.target.value) })}
                              />
                              <button className="btn primary small">Add position</button>
                            </form>
                            {positions.map(position => (
                              <p className="list-row" key={position.id}>
                                {position.title} · {position.seats} seat(s)
                              </p>
                            ))}
                          </div>

                          <div>
                            <h3>Add eligible voter</h3>
                            <form onSubmit={addVoter}>
                              <Field
                                label="Voter name"
                                value={vForm.name}
                                onChange={e => setVForm({ ...vForm, name: e.target.value })}
                              />
                              <Field
                                label="Voter email"
                                type="email"
                                value={vForm.email}
                                onChange={e => setVForm({ ...vForm, email: e.target.value })}
                              />
                              <button className="btn primary small">Add voter</button>
                            </form>
                          </div>

                          <div>
                            <h3>Add candidate</h3>
                            <form onSubmit={addCandidate}>
                              <label className="field">
                                <span>Position</span>
                                <select
                                  required
                                  value={cForm.position_id}
                                  onChange={e => setCForm({ ...cForm, position_id: e.target.value })}
                                >
                                  <option value="">Choose position</option>
                                  {positions.map(position => (
                                    <option key={position.id} value={position.id}>{position.title}</option>
                                  ))}
                                </select>
                              </label>
                              <Field
                                label="Candidate name"
                                value={cForm.name}
                                onChange={e => setCForm({ ...cForm, name: e.target.value })}
                              />
                              <Field
                                label="Candidate statement"
                                value={cForm.statement}
                                onChange={e => setCForm({ ...cForm, statement: e.target.value })}
                              />
                              <button className="btn primary small">Add candidate</button>
                            </form>
                          </div>
                        </div>

                        <h3>Approved candidates</h3>
                        {candidates.map(candidate => (
                          <p className="list-row" key={candidate.id}>
                            {candidate.name} · {positions.find(p => p.id === candidate.position_id)?.title || 'Position'}
                          </p>
                        ))}
                      </Card>
                    )}
                  </>
                )}
                {tab === 'nominations' && user.role === 'admin' && (
                  <>
                    <Header
                      title="Nominations"
                      sub="Review nominations submitted by nominators in your organization."
                    />
                    {nominations.length === 0 ? (
                      <Card><p>No nominations submitted yet.</p></Card>
                    ) : (
                      <div className="grid two">
                        {nominations.map(item => (
                          <Card key={item.id}>
                            <div className="row-between">
                              <span className="pill">{item.status}</span>
                              <small>{item.election_title} · {item.position_title}</small>
                            </div>
                            <h3>{item.candidate_name}</h3>
                            <p>{item.statement || 'No candidate description provided.'}</p>
                            <p>
                              Submitted by <strong>{item.nominator_name}</strong>
                              {item.nominator_email ? ` (${item.nominator_email})` : ''}
                            </p>
                            {item.status === 'pending' && (
                              <div className="row-between">
                                <button
                                  className="btn primary small"
                                  type="button"
                                  onClick={() => reviewNom(item.id, 'approve')}
                                >
                                  Accept
                                </button>
                                <button
                                  className="btn ghost small"
                                  type="button"
                                  onClick={() => reviewNom(item.id, 'reject')}
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </Card>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {tab === 'reports' && user.role === 'admin' && (
                  <>
                    <Header
                      title="Reports & audit"
                      sub="Live candidate vote totals for your organization. Results refresh every 5 seconds and are visible only to admins."
                    />
                    <Card>
                      <h3>Candidate vote totals</h3>
                      <label className="field">
                        <span>Election</span>
                        <select
                          value={reportElectionId}
                          onChange={event => {
                            const electionId = event.target.value;
                            setReportElectionId(electionId);
                            setResults(null);
                          }}
                        >
                          <option value="">Choose election</option>
                          {elections.map(election => (
                            <option key={election.id} value={election.id}>
                              {election.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        className="btn primary"
                        type="button"
                        disabled={!reportElectionId}
                        onClick={() => loadResults(reportElectionId)}
                      >
                        Refresh now
                      </button>
                      {results && (
                        <>
                          <h4>{results.title} · {results.ballots_counted} ballots counted</h4>
                          {results.results.length > 0 && (
                            <div style={{ width: '100%', height: 300 }}>
                              <ResponsiveContainer>
                                <LineChart data={results.results}>
                                  <CartesianGrid strokeDasharray="3 3" />
                                  <XAxis dataKey="candidate" />
                                  <YAxis allowDecimals={false} />
                                  <Tooltip />
                                  <Line
                                    type="monotone"
                                    dataKey="votes"
                                    stroke="#8c76ff"
                                    strokeWidth={2}
                                  />
                                </LineChart>
                              </ResponsiveContainer>
                            </div>
                          )}
                          {results.results.length === 0 ? (
                            <p>No candidate results are available.</p>
                          ) : (
                            results.results.map(item => (
                              <div className="list-row row-between" key={item.candidate_id}>
                                <strong>{item.candidate}</strong>
                                <span>{item.votes} vote(s)</span>
                              </div>
                            ))
                          )}
                        </>
                      )}
                    </Card>
                  </>
                )}
{tab === 'election-details' && user.role === 'nominator' && (
  <>
    <Header
      title={selected?.title || 'Election Details'}
      sub={selected?.description || 'View election positions and candidates.'}
    />

    <button
      className="btn ghost"
      onClick={() => setTab('dashboard')}
    >
      ← Back to Dashboard
    </button>

    <Card>
      <h3>Available Positions</h3>

      {positions.length === 0 ? (
        <p>No positions available for this election.</p>
      ) : (
        positions.map(position => (
          <div className="list-row" key={position.id}>
            <strong>{position.title}</strong>
          </div>
        ))
      )}
    </Card>

    <Card>
      <h3>Election Candidates</h3>

      {candidates.length === 0 ? (
        <p>No candidates available yet.</p>
      ) : (
        candidates.map(candidate => (
          <div className="list-row" key={candidate.id}>
            <div>
              <strong>{candidate.name || candidate.candidate_name}</strong>
              <p>{candidate.statement || ''}</p>
            </div>
          </div>
        ))
      )}
    </Card>
  </>
)}

{tab === 'voter-election-details' && user.role === 'voter' && (
  <>
    <Header
      title={selected?.title || 'Election Details'}
      sub="Select your preferred candidates and submit your vote."
    />

    <button
      className="btn ghost"
      onClick={() => setTab('dashboard')}
    >
      ← Back to Dashboard
    </button>

{positions.map(position => {
  const positionCandidates = candidates.filter(
    candidate => candidate.position_id === position.id
  );

  return (
    <Card key={position.id}>
      <h3>{position.title}</h3>
      <p>Select up to {position.seats} candidate(s).</p>

      {positionCandidates.length === 0 ? (
        <p>No approved candidates available.</p>
      ) : (
        positionCandidates.map(candidate => (
          <label
            className="list-row"
            key={candidate.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              cursor: 'pointer'
            }}
          >
            <input
              type={position.seats === 1 ? 'radio' : 'checkbox'}
              name={`position-${position.id}`}
              checked={(voteChoices[position.id] || []).includes(candidate.id)}
              onChange={() => toggleVoteChoice(
                position.id,
                candidate.id,
                position.seats
              )}
            />

            <div>
              <strong>
                {candidate.name || candidate.candidate_name}
              </strong>
              <p>{candidate.statement || ''}</p>
            </div>
          </label>
        ))
      )}
    </Card>
  );
})}

{voteMessage && <p>{voteMessage}</p>}

<button
  type="button"
  className="btn"
  onClick={() => {
    console.log('Submit button clicked');
    submitVote();
  }}
  disabled={voteLoading}
>
  {voteLoading ? 'Submitting...' : 'Submit My Vote'}
</button>

    </>
                )}
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      <footer className="footer">
        <a className="brand" onClick={() => go('home')}>
          <span className="brandmark"><Vote /></span>
          VOTE<span>SPHERE</span>
        </a>
        <span>© 2026 VOTESPHERE · Development edition</span>
        <span>Demo project · Use test data only</span>
      </footer>

      {toast && (
        <motion.div
          className="toast"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <CheckCircle2 size={18} />
          {toast}
        </motion.div>
      )}
    </div>
  );
}
