# FFPMA Database Schema Audit Report

Generated: 2026-03-24T13:33:30.480Z

Audit Method: Programmatic extraction of Drizzle pgTable definitions from schema.ts, models/auth.ts, models/chat.ts, schema/intake.ts cross-referenced against live PostgreSQL information_schema.

## Summary
- Live database tables: 123
- Drizzle schema definitions: 123
- Missing from database: 0
- Extra in database (no schema def): 0
- Column drift issues: 0
- Idempotency tables (Task #151): All present

## Per-Table Audit
| Table | DB Cols | Schema Cols | Status |
|-------|---------|-------------|--------|
| `achievements` | 10 | 10 | OK |
| `agent_circuit_breaker` | 7 | 7 | OK |
| `agent_configurations` | 11 | 11 | OK |
| `agent_distributed_locks` | 4 | 4 | OK |
| `agent_idempotency` | 8 | 8 | OK |
| `agent_library_chunks` | 11 | 11 | OK |
| `agent_library_files` | 11 | 11 | OK |
| `agent_registry` | 17 | 17 | OK |
| `agent_research_collections` | 9 | 9 | OK |
| `agent_research_queries` | 9 | 9 | OK |
| `agent_task_reviews` | 11 | 11 | OK |
| `agent_tasks` | 29 | 29 | OK |
| `ai_analysis_requests` | 12 | 12 | OK |
| `ai_model_evaluations` | 9 | 9 | OK |
| `ai_usage_logs` | 17 | 17 | OK |
| `api_audit_logs` | 10 | 10 | OK |
| `api_keys` | 9 | 9 | OK |
| `athena_email_approvals` | 11 | 11 | OK |
| `blood_analysis_samples` | 20 | 20 | OK |
| `blood_sample_relations` | 5 | 5 | OK |
| `blood_sample_tags` | 4 | 4 | OK |
| `blood_samples` | 36 | 36 | OK |
| `bloodwork_uploads` | 26 | 26 | OK |
| `categories` | 9 | 9 | OK |
| `chat_messages` | 9 | 9 | OK |
| `chat_participants` | 5 | 5 | OK |
| `chat_rooms` | 6 | 6 | OK |
| `chat_threads` | 3 | 3 | OK |
| `clinic_node_events` | 9 | 9 | OK |
| `clinic_nodes` | 31 | 31 | OK |
| `clinics` | 43 | 43 | OK |
| `contracts` | 23 | 23 | OK |
| `conversations` | 10 | 10 | OK |
| `daily_briefings` | 7 | 7 | OK |
| `database_backups` | 16 | 16 | OK |
| `diane_conversations` | 6 | 6 | OK |
| `diane_knowledge` | 13 | 13 | OK |
| `diane_messages` | 5 | 5 | OK |
| `discussion_replies` | 10 | 10 | OK |
| `discussion_threads` | 13 | 13 | OK |
| `division_leads` | 11 | 11 | OK |
| `doctor_appointments` | 11 | 11 | OK |
| `doctor_onboarding` | 22 | 22 | OK |
| `doctor_patient_messages` | 16 | 16 | OK |
| `doctor_prospects` | 23 | 23 | OK |
| `drive_assets` | 17 | 17 | OK |
| `drive_documents` | 21 | 21 | OK |
| `frequencies` | 19 | 19 | OK |
| `frequency_categories` | 8 | 8 | OK |
| `generated_protocols` | 29 | 29 | OK |
| `global_jurisdictions` | 23 | 23 | OK |
| `implemented_outputs` | 14 | 14 | OK |
| `intake_forms` | 14 | 14 | OK |
| `lab_orders` | 13 | 13 | OK |
| `lab_results` | 16 | 16 | OK |
| `legal_documents` | 22 | 22 | OK |
| `library_items` | 22 | 22 | OK |
| `member_enrollment` | 14 | 14 | OK |
| `member_profiles` | 17 | 17 | OK |
| `messages` | 5 | 5 | OK |
| `module_bookmarks` | 5 | 5 | OK |
| `module_content` | 6 | 6 | OK |
| `module_quizzes` | 5 | 5 | OK |
| `network_doctors` | 16 | 16 | OK |
| `node_replication_logs` | 10 | 10 | OK |
| `openclaw_messages` | 10 | 10 | OK |
| `openclaw_tasks` | 14 | 14 | OK |
| `order_items` | 6 | 6 | OK |
| `orders` | 12 | 12 | OK |
| `patient_protocols` | 20 | 20 | OK |
| `patient_records` | 23 | 23 | OK |
| `patient_uploads` | 20 | 20 | OK |
| `payments` | 15 | 15 | OK |
| `pipeline_runs` | 16 | 16 | OK |
| `plasma_devices` | 18 | 18 | OK |
| `plasma_protocol_mappings` | 12 | 12 | OK |
| `plasma_session_logs` | 25 | 25 | OK |
| `pma_filing_documents` | 13 | 13 | OK |
| `pma_officers` | 7 | 7 | OK |
| `practice_analytics` | 15 | 15 | OK |
| `product_role_prices` | 6 | 6 | OK |
| `product_variations` | 12 | 12 | OK |
| `products` | 23 | 23 | OK |
| `program_enrollments` | 8 | 8 | OK |
| `programs` | 11 | 11 | OK |
| `protocol_review_audit_log` | 11 | 11 | OK |
| `quiz_answers` | 5 | 5 | OK |
| `quiz_attempts` | 10 | 10 | OK |
| `quiz_questions` | 9 | 9 | OK |
| `quiz_responses` | 6 | 6 | OK |
| `quizzes` | 18 | 18 | OK |
| `referrals` | 14 | 14 | OK |
| `research_papers` | 15 | 15 | OK |
| `saved_test_panels` | 8 | 8 | OK |
| `sentinel_notifications` | 11 | 11 | OK |
| `sessions` | 3 | 3 | OK |
| `support_conversations` | 9 | 9 | OK |
| `support_messages` | 5 | 5 | OK |
| `sync_events` | 9 | 9 | OK |
| `sync_jobs` | 12 | 12 | OK |
| `track_enrollments` | 8 | 8 | OK |
| `track_modules` | 5 | 5 | OK |
| `training_certifications` | 19 | 19 | OK |
| `training_module_key_points` | 4 | 4 | OK |
| `training_module_sections` | 6 | 6 | OK |
| `training_modules` | 28 | 28 | OK |
| `training_quizzes` | 9 | 9 | OK |
| `training_tracks` | 12 | 12 | OK |
| `ui_refactor_proposals` | 8 | 8 | OK |
| `user_achievements` | 6 | 6 | OK |
| `user_notification_preferences` | 12 | 12 | OK |
| `user_notifications` | 8 | 8 | OK |
| `user_progress` | 13 | 13 | OK |
| `user_progress_tracking` | 7 | 7 | OK |
| `user_quiz_results` | 7 | 7 | OK |
| `user_wp_roles` | 5 | 5 | OK |
| `users` | 11 | 11 | OK |
| `vitality_assessments` | 24 | 24 | OK |
| `webhook_endpoints` | 8 | 8 | OK |
| `wp_role_definitions` | 8 | 8 | OK |
| `wp_role_mappings` | 10 | 10 | OK |
| `wp_sync_tracking` | 15 | 15 | OK |
| `wp_webhooks` | 7 | 7 | OK |

## Conclusion
Schema is fully aligned with the live database. No drift detected. All idempotency tables from Task #151 are present.