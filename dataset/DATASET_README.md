# Dataset Used in SmartFace

SmartFace uses a small, locally collected operational dataset rather than
training a large facial-recognition model from scratch.

## 1. Student enrollment samples

For each consenting student, SmartFace captures multiple webcam samples with:

- front pose;
- slight left pose;
- slight right pose;
- small expression differences;
- normal lighting variation;
- acceptable blur, brightness and face size.

Each accepted image produces a normalized 512-dimensional ArcFace embedding.
The system calculates a centroid embedding for the student profile.

## 2. Calibration probes

The calibration dataset contains:

- independent known-person probes;
- unknown-person probes;
- genuine similarity scores;
- impostor similarity scores;
- image-quality metadata.

These probes are used to recommend the recognition threshold and ambiguity
margin.

## 3. Attendance dataset

The application generates structured records for:

- programs;
- semesters;
- sections;
- courses;
- students;
- course assignments;
- attendance sessions;
- present and absent records;
- corrections;
- analytics and audit events.

## Dataset size

The final dataset size depends on how many students are enrolled and how many
known/unknown calibration probes are collected.

Fill `dataset_manifest.csv` with the actual final counts before submission.

## Privacy

Face images and embeddings are biometric data.

Recommended submission:

- include this dataset description;
- include an anonymized manifest;
- include the model files;
- allow the instructor to enroll a new test identity.

Do not include real student facial images without consent and private transfer.

## Training statement

The enrollment samples create project-specific biometric templates and
calibration results. They do not retrain SCRFD, ArcFace or MiniFASNet from
scratch.
