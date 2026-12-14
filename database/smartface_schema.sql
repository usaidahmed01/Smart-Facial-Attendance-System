-- SmartFace PostgreSQL schema (generated with pg_dump --schema-only).
-- Every ck_* CHECK constraint, uq_* UNIQUE constraint, ux_* partial unique index
-- and FOREIGN KEY below is enforced by PostgreSQL itself. See database/ACID_COMPLIANCE.md.
-- The backend creates and upgrades this schema automatically on startup (app/schema.py).

-- PostgreSQL database dump

-- Name: public; Type: SCHEMA; Schema: -; Owner: -

-- *not* creating schema, since initdb creates it

-- Name: academic_terms; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.academic_terms (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    year integer NOT NULL,
    term_number integer NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    is_active boolean NOT NULL,
    CONSTRAINT ck_academic_terms_date_order CHECK ((start_date <= end_date)),
    CONSTRAINT ck_academic_terms_term_number CHECK ((term_number = ANY (ARRAY[1, 2]))),
    CONSTRAINT ck_academic_terms_year_range CHECK (((year >= 2000) AND (year <= 2100)))
);

-- Name: academic_terms_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.academic_terms_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: academic_terms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.academic_terms_id_seq OWNED BY public.academic_terms.id;

-- Name: app_users; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.app_users (
    id integer NOT NULL,
    full_name character varying(120) NOT NULL,
    email character varying(150) NOT NULL,
    password_hash character varying(255) NOT NULL,
    role character varying(20) NOT NULL,
    is_active boolean NOT NULL,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_app_users_email_format CHECK ((((email)::text = lower(btrim((email)::text))) AND ((email)::text ~~ '%_@_%._%'::text))),
    CONSTRAINT ck_app_users_full_name_present CHECK ((length(btrim((full_name)::text)) >= 2)),
    CONSTRAINT ck_app_users_role CHECK (((role)::text = ANY ((ARRAY['teacher'::character varying, 'viewer'::character varying])::text[])))
);

-- Name: app_users_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.app_users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: app_users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.app_users_id_seq OWNED BY public.app_users.id;

-- Name: attendance_correction_logs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.attendance_correction_logs (
    id integer NOT NULL,
    record_id integer NOT NULL,
    session_id integer NOT NULL,
    student_id integer NOT NULL,
    previous_status character varying(20) NOT NULL,
    new_status character varying(20) NOT NULL,
    previous_method character varying(30),
    new_method character varying(30) NOT NULL,
    previous_recognition_similarity double precision,
    previous_passive_real_score double precision,
    reason character varying(300) NOT NULL,
    changed_by character varying(120) NOT NULL,
    corrected_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_attendance_corrections_new_status CHECK (((new_status)::text = ANY ((ARRAY['present'::character varying, 'absent'::character varying])::text[]))),
    CONSTRAINT ck_attendance_corrections_previous_status CHECK (((previous_status)::text = ANY ((ARRAY['present'::character varying, 'absent'::character varying])::text[]))),
    CONSTRAINT ck_attendance_corrections_reason_present CHECK ((length(btrim((reason)::text)) >= 5)),
    CONSTRAINT ck_attendance_corrections_status_changes CHECK (((previous_status)::text <> (new_status)::text))
);

-- Name: attendance_correction_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.attendance_correction_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: attendance_correction_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.attendance_correction_logs_id_seq OWNED BY public.attendance_correction_logs.id;

-- Name: attendance_records; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.attendance_records (
    id integer NOT NULL,
    session_id integer NOT NULL,
    student_id integer NOT NULL,
    status character varying(20) NOT NULL,
    method character varying(30) NOT NULL,
    recognition_similarity double precision,
    passive_real_score double precision,
    marked_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_attendance_records_automatic_absent_status CHECK ((((method)::text <> 'automatic_absent'::text) OR ((status)::text = 'absent'::text))),
    CONSTRAINT ck_attendance_records_liveness_range CHECK (((passive_real_score IS NULL) OR ((passive_real_score >= (0)::double precision) AND (passive_real_score <= (1)::double precision)))),
    CONSTRAINT ck_attendance_records_method CHECK (((method)::text = ANY ((ARRAY['face_head_movement'::character varying, 'face_liveness'::character varying, 'automatic_absent'::character varying, 'manual_correction'::character varying])::text[]))),
    CONSTRAINT ck_attendance_records_similarity_range CHECK (((recognition_similarity IS NULL) OR ((recognition_similarity >= ('-1'::integer)::double precision) AND (recognition_similarity <= (1)::double precision)))),
    CONSTRAINT ck_attendance_records_status CHECK (((status)::text = ANY ((ARRAY['present'::character varying, 'absent'::character varying])::text[])))
);

-- Name: attendance_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.attendance_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: attendance_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.attendance_records_id_seq OWNED BY public.attendance_records.id;

-- Name: attendance_sessions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.attendance_sessions (
    id integer NOT NULL,
    title character varying(150) NOT NULL,
    course_id integer NOT NULL,
    section_id integer NOT NULL,
    session_date date NOT NULL,
    status character varying(20) NOT NULL,
    include_additional_students boolean NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    closing_note character varying(300),
    CONSTRAINT ck_attendance_sessions_closed_has_end_time CHECK (((((status)::text = 'active'::text) AND (ended_at IS NULL)) OR (((status)::text = 'closed'::text) AND (ended_at IS NOT NULL)))),
    CONSTRAINT ck_attendance_sessions_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'closed'::character varying])::text[]))),
    CONSTRAINT ck_attendance_sessions_time_order CHECK (((ended_at IS NULL) OR (ended_at >= started_at))),
    CONSTRAINT ck_attendance_sessions_title_present CHECK ((length(btrim((title)::text)) > 0))
);

-- Name: attendance_sessions_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.attendance_sessions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: attendance_sessions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.attendance_sessions_id_seq OWNED BY public.attendance_sessions.id;

-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.audit_logs (
    id integer NOT NULL,
    user_id integer,
    actor_name character varying(120) NOT NULL,
    actor_email character varying(150) NOT NULL,
    actor_role character varying(20) NOT NULL,
    action character varying(40) NOT NULL,
    method character varying(10) NOT NULL,
    path character varying(300) NOT NULL,
    query_string character varying(500),
    status_code integer NOT NULL,
    resource_type character varying(80),
    resource_id integer,
    description character varying(400) NOT NULL,
    ip_address character varying(64),
    duration_ms integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_audit_logs_duration_non_negative CHECK ((duration_ms >= 0)),
    CONSTRAINT ck_audit_logs_status_code_range CHECK (((status_code >= 100) AND (status_code <= 599)))
);

-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.audit_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;

-- Name: courses; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.courses (
    id integer NOT NULL,
    code character varying(20) NOT NULL,
    name character varying(150) NOT NULL,
    is_provisional boolean NOT NULL,
    CONSTRAINT ck_courses_code_format CHECK ((((code)::text = upper(btrim((code)::text))) AND (length((code)::text) >= 2))),
    CONSTRAINT ck_courses_name_present CHECK ((length(btrim((name)::text)) > 0))
);

-- Name: courses_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.courses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: courses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.courses_id_seq OWNED BY public.courses.id;

-- Name: curriculum_courses; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.curriculum_courses (
    id integer NOT NULL,
    program_id integer NOT NULL,
    semester_id integer NOT NULL,
    course_id integer NOT NULL,
    is_core boolean NOT NULL
);

-- Name: curriculum_courses_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.curriculum_courses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: curriculum_courses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.curriculum_courses_id_seq OWNED BY public.curriculum_courses.id;

-- Name: face_profiles; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.face_profiles (
    id integer NOT NULL,
    student_id integer NOT NULL,
    status character varying(20) NOT NULL,
    required_samples integer NOT NULL,
    sample_count integer NOT NULL,
    centroid_embedding json,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_face_profiles_registered_is_complete CHECK ((((status)::text <> 'registered'::text) OR ((sample_count >= required_samples) AND (centroid_embedding IS NOT NULL)))),
    CONSTRAINT ck_face_profiles_required_samples_positive CHECK ((required_samples > 0)),
    CONSTRAINT ck_face_profiles_sample_count_non_negative CHECK ((sample_count >= 0)),
    CONSTRAINT ck_face_profiles_status CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'registered'::character varying])::text[])))
);

-- Name: face_profiles_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.face_profiles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: face_profiles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.face_profiles_id_seq OWNED BY public.face_profiles.id;

-- Name: face_samples; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.face_samples (
    id integer NOT NULL,
    profile_id integer NOT NULL,
    sample_number integer NOT NULL,
    image_path character varying(500) NOT NULL,
    embedding json NOT NULL,
    detection_score double precision NOT NULL,
    blur_score double precision NOT NULL,
    brightness double precision NOT NULL,
    face_width integer NOT NULL,
    face_height integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_face_samples_blur_non_negative CHECK ((blur_score >= (0)::double precision)),
    CONSTRAINT ck_face_samples_brightness_range CHECK (((brightness >= (0)::double precision) AND (brightness <= (255)::double precision))),
    CONSTRAINT ck_face_samples_detection_score_range CHECK (((detection_score >= (0)::double precision) AND (detection_score <= (1)::double precision))),
    CONSTRAINT ck_face_samples_face_size_positive CHECK (((face_width > 0) AND (face_height > 0))),
    CONSTRAINT ck_face_samples_sample_number_positive CHECK ((sample_number > 0))
);

-- Name: face_samples_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.face_samples_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: face_samples_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.face_samples_id_seq OWNED BY public.face_samples.id;

-- Name: programs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.programs (
    id integer NOT NULL,
    code character varying(10) NOT NULL,
    name character varying(100) NOT NULL,
    CONSTRAINT ck_programs_code_format CHECK ((((code)::text = upper(btrim((code)::text))) AND (length((code)::text) >= 2))),
    CONSTRAINT ck_programs_name_present CHECK ((length(btrim((name)::text)) > 0))
);

-- Name: programs_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.programs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: programs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.programs_id_seq OWNED BY public.programs.id;

-- Name: recognition_calibration_samples; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.recognition_calibration_samples (
    id integer NOT NULL,
    sample_type character varying(20) NOT NULL,
    expected_student_id integer,
    embedding json NOT NULL,
    detection_score double precision NOT NULL,
    blur_score double precision NOT NULL,
    brightness double precision NOT NULL,
    face_width integer NOT NULL,
    face_height integer NOT NULL,
    captured_by_user_id integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_calibration_samples_detection_score_range CHECK (((detection_score >= (0)::double precision) AND (detection_score <= (1)::double precision))),
    CONSTRAINT ck_calibration_samples_expected_student CHECK (((((sample_type)::text = 'known'::text) AND (expected_student_id IS NOT NULL)) OR (((sample_type)::text = 'unknown'::text) AND (expected_student_id IS NULL)))),
    CONSTRAINT ck_calibration_samples_face_size_positive CHECK (((face_width > 0) AND (face_height > 0))),
    CONSTRAINT ck_calibration_samples_type CHECK (((sample_type)::text = ANY ((ARRAY['known'::character varying, 'unknown'::character varying])::text[])))
);

-- Name: recognition_calibration_samples_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.recognition_calibration_samples_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: recognition_calibration_samples_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.recognition_calibration_samples_id_seq OWNED BY public.recognition_calibration_samples.id;

-- Name: recognition_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.recognition_settings (
    id integer NOT NULL,
    recognition_threshold double precision NOT NULL,
    ambiguity_margin double precision NOT NULL,
    is_calibrated boolean NOT NULL,
    updated_by_user_id integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_recognition_settings_margin_range CHECK (((ambiguity_margin >= (0)::double precision) AND (ambiguity_margin <= (1)::double precision))),
    CONSTRAINT ck_recognition_settings_singleton CHECK ((id = 1)),
    CONSTRAINT ck_recognition_settings_threshold_range CHECK (((recognition_threshold >= (0)::double precision) AND (recognition_threshold <= (1)::double precision)))
);

-- Name: sections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.sections (
    id integer NOT NULL,
    name character varying(20) NOT NULL,
    program_id integer NOT NULL,
    semester_id integer NOT NULL,
    is_active boolean NOT NULL,
    CONSTRAINT ck_sections_name_format CHECK ((((name)::text = upper(btrim((name)::text))) AND (length((name)::text) >= 1)))
);

-- Name: sections_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.sections_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: sections_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.sections_id_seq OWNED BY public.sections.id;

-- Name: semesters; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.semesters (
    id integer NOT NULL,
    number integer NOT NULL,
    CONSTRAINT ck_semesters_number_range CHECK (((number >= 1) AND (number <= 8)))
);

-- Name: semesters_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.semesters_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: semesters_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.semesters_id_seq OWNED BY public.semesters.id;

-- Name: student_course_enrollments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.student_course_enrollments (
    id integer NOT NULL,
    student_id integer NOT NULL,
    course_id integer NOT NULL,
    enrollment_type character varying(20) NOT NULL,
    is_active boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_student_course_enrollments_type CHECK (((enrollment_type)::text = ANY ((ARRAY['regular'::character varying, 'additional'::character varying])::text[])))
);

-- Name: student_course_enrollments_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.student_course_enrollments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: student_course_enrollments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.student_course_enrollments_id_seq OWNED BY public.student_course_enrollments.id;

-- Name: students; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.students (
    id integer NOT NULL,
    seat_number character varying(20) NOT NULL,
    full_name character varying(120) NOT NULL,
    email character varying(150),
    batch_year integer NOT NULL,
    section_id integer NOT NULL,
    status character varying(20) NOT NULL,
    face_status character varying(20) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_students_batch_matches_seat CHECK ((batch_year = (2000 + (SUBSTRING(seat_number FROM 2 FOR 2))::integer))),
    CONSTRAINT ck_students_email_format CHECK (((email IS NULL) OR (((email)::text = lower((email)::text)) AND ((email)::text ~~ '%_@_%._%'::text)))),
    CONSTRAINT ck_students_face_status CHECK (((face_status)::text = ANY ((ARRAY['pending'::character varying, 'registered'::character varying])::text[]))),
    CONSTRAINT ck_students_full_name_present CHECK ((length(btrim((full_name)::text)) >= 2)),
    CONSTRAINT ck_students_seat_number_format CHECK (((seat_number)::text ~ '^B[0-9]{11}$'::text)),
    CONSTRAINT ck_students_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying])::text[])))
);

-- Name: students_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.students_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: students_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.students_id_seq OWNED BY public.students.id;

-- Name: system_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.system_settings (
    id integer NOT NULL,
    institution_name character varying(160) NOT NULL,
    timezone_name character varying(80) NOT NULL,
    default_attendance_threshold double precision NOT NULL,
    backup_retention_count integer NOT NULL,
    include_face_images_in_backup boolean NOT NULL,
    updated_by_user_id integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_system_settings_institution_present CHECK ((length(btrim((institution_name)::text)) >= 2)),
    CONSTRAINT ck_system_settings_retention_range CHECK (((backup_retention_count >= 1) AND (backup_retention_count <= 50))),
    CONSTRAINT ck_system_settings_singleton CHECK ((id = 1)),
    CONSTRAINT ck_system_settings_threshold_range CHECK (((default_attendance_threshold >= (1)::double precision) AND (default_attendance_threshold <= (99)::double precision)))
);

-- Name: academic_terms id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.academic_terms ALTER COLUMN id SET DEFAULT nextval('public.academic_terms_id_seq'::regclass);

-- Name: app_users id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.app_users ALTER COLUMN id SET DEFAULT nextval('public.app_users_id_seq'::regclass);

-- Name: attendance_correction_logs id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_correction_logs ALTER COLUMN id SET DEFAULT nextval('public.attendance_correction_logs_id_seq'::regclass);

-- Name: attendance_records id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_records ALTER COLUMN id SET DEFAULT nextval('public.attendance_records_id_seq'::regclass);

-- Name: attendance_sessions id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_sessions ALTER COLUMN id SET DEFAULT nextval('public.attendance_sessions_id_seq'::regclass);

-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);

-- Name: courses id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.courses ALTER COLUMN id SET DEFAULT nextval('public.courses_id_seq'::regclass);

-- Name: curriculum_courses id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses ALTER COLUMN id SET DEFAULT nextval('public.curriculum_courses_id_seq'::regclass);

-- Name: face_profiles id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_profiles ALTER COLUMN id SET DEFAULT nextval('public.face_profiles_id_seq'::regclass);

-- Name: face_samples id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_samples ALTER COLUMN id SET DEFAULT nextval('public.face_samples_id_seq'::regclass);

-- Name: programs id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.programs ALTER COLUMN id SET DEFAULT nextval('public.programs_id_seq'::regclass);

-- Name: recognition_calibration_samples id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_calibration_samples ALTER COLUMN id SET DEFAULT nextval('public.recognition_calibration_samples_id_seq'::regclass);

-- Name: sections id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.sections ALTER COLUMN id SET DEFAULT nextval('public.sections_id_seq'::regclass);

-- Name: semesters id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.semesters ALTER COLUMN id SET DEFAULT nextval('public.semesters_id_seq'::regclass);

-- Name: student_course_enrollments id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.student_course_enrollments ALTER COLUMN id SET DEFAULT nextval('public.student_course_enrollments_id_seq'::regclass);

-- Name: students id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.students ALTER COLUMN id SET DEFAULT nextval('public.students_id_seq'::regclass);

-- Name: academic_terms academic_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_pkey PRIMARY KEY (id);

-- Name: app_users app_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.app_users
    ADD CONSTRAINT app_users_pkey PRIMARY KEY (id);

-- Name: attendance_correction_logs attendance_correction_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_correction_logs
    ADD CONSTRAINT attendance_correction_logs_pkey PRIMARY KEY (id);

-- Name: attendance_records attendance_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_pkey PRIMARY KEY (id);

-- Name: attendance_sessions attendance_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_pkey PRIMARY KEY (id);

-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

-- Name: courses courses_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.courses
    ADD CONSTRAINT courses_pkey PRIMARY KEY (id);

-- Name: curriculum_courses curriculum_courses_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses
    ADD CONSTRAINT curriculum_courses_pkey PRIMARY KEY (id);

-- Name: face_profiles face_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_profiles
    ADD CONSTRAINT face_profiles_pkey PRIMARY KEY (id);

-- Name: face_samples face_samples_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_samples
    ADD CONSTRAINT face_samples_pkey PRIMARY KEY (id);

-- Name: programs programs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.programs
    ADD CONSTRAINT programs_pkey PRIMARY KEY (id);

-- Name: recognition_calibration_samples recognition_calibration_samples_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_calibration_samples
    ADD CONSTRAINT recognition_calibration_samples_pkey PRIMARY KEY (id);

-- Name: recognition_settings recognition_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_settings
    ADD CONSTRAINT recognition_settings_pkey PRIMARY KEY (id);

-- Name: sections sections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sections
    ADD CONSTRAINT sections_pkey PRIMARY KEY (id);

-- Name: semesters semesters_number_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.semesters
    ADD CONSTRAINT semesters_number_key UNIQUE (number);

-- Name: semesters semesters_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.semesters
    ADD CONSTRAINT semesters_pkey PRIMARY KEY (id);

-- Name: student_course_enrollments student_course_enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.student_course_enrollments
    ADD CONSTRAINT student_course_enrollments_pkey PRIMARY KEY (id);

-- Name: students students_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_pkey PRIMARY KEY (id);

-- Name: system_settings system_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_pkey PRIMARY KEY (id);

-- Name: academic_terms uq_academic_term; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT uq_academic_term UNIQUE (year, term_number);

-- Name: app_users uq_app_users_email; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.app_users
    ADD CONSTRAINT uq_app_users_email UNIQUE (email);

-- Name: attendance_records uq_attendance_session_student; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT uq_attendance_session_student UNIQUE (session_id, student_id);

-- Name: curriculum_courses uq_curriculum_course; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses
    ADD CONSTRAINT uq_curriculum_course UNIQUE (program_id, semester_id, course_id);

-- Name: face_samples uq_face_profile_sample_number; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_samples
    ADD CONSTRAINT uq_face_profile_sample_number UNIQUE (profile_id, sample_number);

-- Name: sections uq_program_semester_section; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sections
    ADD CONSTRAINT uq_program_semester_section UNIQUE (program_id, semester_id, name);

-- Name: student_course_enrollments uq_student_course_enrollment; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.student_course_enrollments
    ADD CONSTRAINT uq_student_course_enrollment UNIQUE (student_id, course_id);

-- Name: ix_app_users_email; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_app_users_email ON public.app_users USING btree (email);

-- Name: ix_app_users_is_active; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_app_users_is_active ON public.app_users USING btree (is_active);

-- Name: ix_app_users_role; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_app_users_role ON public.app_users USING btree (role);

-- Name: ix_attendance_correction_logs_record_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_correction_logs_record_id ON public.attendance_correction_logs USING btree (record_id);

-- Name: ix_attendance_correction_logs_session_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_correction_logs_session_id ON public.attendance_correction_logs USING btree (session_id);

-- Name: ix_attendance_correction_logs_student_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_correction_logs_student_id ON public.attendance_correction_logs USING btree (student_id);

-- Name: ix_attendance_records_session_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_records_session_id ON public.attendance_records USING btree (session_id);

-- Name: ix_attendance_records_student_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_records_student_id ON public.attendance_records USING btree (student_id);

-- Name: ix_attendance_sessions_course_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_sessions_course_id ON public.attendance_sessions USING btree (course_id);

-- Name: ix_attendance_sessions_section_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_sessions_section_id ON public.attendance_sessions USING btree (section_id);

-- Name: ix_attendance_sessions_status; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_attendance_sessions_status ON public.attendance_sessions USING btree (status);

-- Name: ix_audit_logs_action; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_action ON public.audit_logs USING btree (action);

-- Name: ix_audit_logs_actor_role; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_actor_role ON public.audit_logs USING btree (actor_role);

-- Name: ix_audit_logs_created_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_created_at ON public.audit_logs USING btree (created_at);

-- Name: ix_audit_logs_method; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_method ON public.audit_logs USING btree (method);

-- Name: ix_audit_logs_path; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_path ON public.audit_logs USING btree (path);

-- Name: ix_audit_logs_resource_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_resource_id ON public.audit_logs USING btree (resource_id);

-- Name: ix_audit_logs_resource_type; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_resource_type ON public.audit_logs USING btree (resource_type);

-- Name: ix_audit_logs_status_code; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_status_code ON public.audit_logs USING btree (status_code);

-- Name: ix_audit_logs_user_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_audit_logs_user_id ON public.audit_logs USING btree (user_id);

-- Name: ix_courses_code; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ix_courses_code ON public.courses USING btree (code);

-- Name: ix_face_profiles_student_id; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ix_face_profiles_student_id ON public.face_profiles USING btree (student_id);

-- Name: ix_face_samples_profile_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_face_samples_profile_id ON public.face_samples USING btree (profile_id);

-- Name: ix_programs_code; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ix_programs_code ON public.programs USING btree (code);

-- Name: ix_recognition_calibration_samples_created_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_recognition_calibration_samples_created_at ON public.recognition_calibration_samples USING btree (created_at);

-- Name: ix_recognition_calibration_samples_expected_student_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_recognition_calibration_samples_expected_student_id ON public.recognition_calibration_samples USING btree (expected_student_id);

-- Name: ix_recognition_calibration_samples_sample_type; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_recognition_calibration_samples_sample_type ON public.recognition_calibration_samples USING btree (sample_type);

-- Name: ix_student_course_enrollments_course_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_student_course_enrollments_course_id ON public.student_course_enrollments USING btree (course_id);

-- Name: ix_student_course_enrollments_student_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX ix_student_course_enrollments_student_id ON public.student_course_enrollments USING btree (student_id);

-- Name: ix_students_seat_number; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ix_students_seat_number ON public.students USING btree (seat_number);

-- Name: ux_academic_terms_single_active; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ux_academic_terms_single_active ON public.academic_terms USING btree (is_active) WHERE is_active;

-- Name: ux_attendance_sessions_one_active_per_class; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX ux_attendance_sessions_one_active_per_class ON public.attendance_sessions USING btree (course_id, section_id) WHERE ((status)::text = 'active'::text);

-- Name: attendance_correction_logs attendance_correction_logs_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_correction_logs
    ADD CONSTRAINT attendance_correction_logs_record_id_fkey FOREIGN KEY (record_id) REFERENCES public.attendance_records(id) ON DELETE CASCADE;

-- Name: attendance_correction_logs attendance_correction_logs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_correction_logs
    ADD CONSTRAINT attendance_correction_logs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.attendance_sessions(id) ON DELETE CASCADE;

-- Name: attendance_correction_logs attendance_correction_logs_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_correction_logs
    ADD CONSTRAINT attendance_correction_logs_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE RESTRICT;

-- Name: attendance_records attendance_records_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.attendance_sessions(id) ON DELETE CASCADE;

-- Name: attendance_records attendance_records_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE RESTRICT;

-- Name: attendance_sessions attendance_sessions_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE RESTRICT;

-- Name: attendance_sessions attendance_sessions_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.sections(id) ON DELETE RESTRICT;

-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Name: curriculum_courses curriculum_courses_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses
    ADD CONSTRAINT curriculum_courses_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;

-- Name: curriculum_courses curriculum_courses_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses
    ADD CONSTRAINT curriculum_courses_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE CASCADE;

-- Name: curriculum_courses curriculum_courses_semester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.curriculum_courses
    ADD CONSTRAINT curriculum_courses_semester_id_fkey FOREIGN KEY (semester_id) REFERENCES public.semesters(id) ON DELETE CASCADE;

-- Name: face_profiles face_profiles_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_profiles
    ADD CONSTRAINT face_profiles_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

-- Name: face_samples face_samples_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.face_samples
    ADD CONSTRAINT face_samples_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.face_profiles(id) ON DELETE CASCADE;

-- Name: recognition_calibration_samples recognition_calibration_samples_captured_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_calibration_samples
    ADD CONSTRAINT recognition_calibration_samples_captured_by_user_id_fkey FOREIGN KEY (captured_by_user_id) REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Name: recognition_calibration_samples recognition_calibration_samples_expected_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_calibration_samples
    ADD CONSTRAINT recognition_calibration_samples_expected_student_id_fkey FOREIGN KEY (expected_student_id) REFERENCES public.students(id) ON DELETE CASCADE;

-- Name: recognition_settings recognition_settings_updated_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.recognition_settings
    ADD CONSTRAINT recognition_settings_updated_by_user_id_fkey FOREIGN KEY (updated_by_user_id) REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Name: sections sections_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sections
    ADD CONSTRAINT sections_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE CASCADE;

-- Name: sections sections_semester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sections
    ADD CONSTRAINT sections_semester_id_fkey FOREIGN KEY (semester_id) REFERENCES public.semesters(id) ON DELETE CASCADE;

-- Name: student_course_enrollments student_course_enrollments_course_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.student_course_enrollments
    ADD CONSTRAINT student_course_enrollments_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE RESTRICT;

-- Name: student_course_enrollments student_course_enrollments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.student_course_enrollments
    ADD CONSTRAINT student_course_enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

-- Name: students students_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.sections(id) ON DELETE RESTRICT;

-- Name: system_settings system_settings_updated_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_updated_by_user_id_fkey FOREIGN KEY (updated_by_user_id) REFERENCES public.app_users(id) ON DELETE SET NULL;

-- PostgreSQL database dump complete

