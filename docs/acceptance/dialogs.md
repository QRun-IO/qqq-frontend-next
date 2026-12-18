# Next UI dialog audit

Reviewed December 17, 2026. This review covers 55 dialog, drawer and popover definitions in 52 Next UI source files. It includes 47 Radix dialogs and alerts, one native dialog, and seven elements with a dialog role. Sites that share a frame appear once per frame definition. Host-supplied custom content can still require its own layout review.

## What the checks found

- Keyboard Shortcuts and the command palette exceeded the height of a 360 × 320 viewport. Bounding the entire surface keeps the close button, results and footer controls reachable.
- Save View and Cancel Process had no horizontal margin on a 320-pixel screen. Centered dialogs now share viewport bounds, and long action rows can wrap.
- Cancelling conversation deletion and clearing filters lost focus on the initiating control. The dialogs now use the same focus restoration as the other state-controlled dialogs.
- The process child editor opened on Close. The first editable field now receives focus when the dialog mounts. The parent process still receives the rows through the normal frontend record mechanism.
- The original Add Parts Used defect came from the shared record form applying its full-page action layout inside an inset modal. Standalone process screens and the other dialogs use distinct layouts.

## Regression checks

Exercise the keyboard shortcuts, command palette, saved views, variant picker, process cancellation, conversation deletion and filter clearing in light and dark themes. Confirm the full surface fits at phone width, controls can be reached at short heights, and Escape and Cancel leave the original record and selection intact. Check that long lists scroll to the keyboard selection and irreversible actions never receive an accidental confirmation.

The browser tests use Chromium and the existing Playwright fixtures. Component tests also cover record insertion with a locked parent, restricted field visibility, process row submission and record sharing. These tests sample behavior. The inventory records source review. Interactive coverage varies by dialog and excludes other browsers and native clients.

## Inventory

| Source | Scope of change | Finding or action |
| --- | --- | --- |
| [alerts/AlertsBellPopover](../../src/components/alerts/AlertsBellPopover.tsx) | Reviewed | Notifications use calculated popover placement and a scrollable list. |
| [assistant/AssistantPanel](../../src/components/assistant/AssistantPanel.tsx) | Updated | Bound long conversation titles, wrap actions and restore the delete button on cancellation. |
| [assistant/AssistantPanel](../../src/components/assistant/AssistantPanel.tsx) | Reviewed | Assistant sheet uses viewport height and its own composer focus handling. |
| [collaboration/CollaborationDialog](../../src/components/collaboration/CollaborationDialog.tsx) | Reviewed | Collaboration frame separates its title from its scrolling content. |
| [data-analysis/AnalysisDialog](../../src/components/data-analysis/AnalysisDialog.tsx) | Reviewed | Analysis dialogs already bound and scroll their content. |
| [data-analysis/ProfileParts](../../src/components/data-analysis/ProfileParts.tsx) | Reviewed | Analysis preview uses a full-height drawer with caller-managed return focus. |
| [data-analysis/RelationshipExplorer](../../src/components/data-analysis/RelationshipExplorer.tsx) | Updated | Restore focus when leaving the comparison filter editor. |
| [databags/DataBagEditorDialog](../../src/components/databags/DataBagEditorDialog.tsx) | Updated | Wrap editor tools and long names. Keep the action bar aligned with the editor. |
| [esb/EsbActions](../../src/components/esb/EsbActions.tsx) | Updated | Bound the confirmation, align actions and return focus on close. |
| [esb/EsbMessageList](../../src/components/esb/EsbMessageList.tsx) | Reviewed | Message details use a scrolling dialog with a native Radix trigger. |
| [feedback/CommandMenu](../../src/components/feedback/CommandMenu.tsx) | Updated | Limit the entire command palette. Scroll results between the search box and keyboard hints. |
| [feedback/KeyboardShortcutsDialog](../../src/components/feedback/KeyboardShortcutsDialog.tsx) | Updated | Keep the title and single-key switch visible while shortcut groups scroll and wrap. |
| [forms/ChildRecordListEditor](../../src/components/forms/ChildRecordListEditor.tsx) | Shared form | Use the shared form layout and show fixed references from the supplied defaults. |
| [forms/CronScheduleEditor](../../src/components/forms/CronScheduleEditor.tsx) | Reviewed | Schedule editor constrains the popover to available space. |
| [forms/PickerDialogFrame](../../src/components/forms/PickerDialogFrame.tsx) | Reviewed | Record and related-record pickers share a viewport-inset layout. |
| [forms/UnsavedChangesDialog](../../src/components/forms/UnsavedChangesDialog.tsx) | Updated | Align actions and ensure the warning icon works in both themes. Keep Stay as the safe choice. |
| [help/HelpPanel](../../src/components/help/HelpPanel.tsx) | Reviewed | Help uses a scrolling drawer. |
| [jobs/JobsPopover](../../src/components/jobs/JobsPopover.tsx) | Updated | Account for the header when limiting the Jobs list on short screens. |
| [layout/AboutDialog](../../src/components/layout/AboutDialog.tsx) | Updated | Limit the whole About dialog. Let the body shrink between the title and actions. |
| [layout/InactivityLogoff](../../src/components/layout/InactivityLogoff.tsx) | Updated | Keep the session warning reachable in a reduced viewport. |
| [layout/Sidebar](../../src/components/layout/Sidebar.tsx) | Reviewed | Mobile navigation is a full-height sheet with its own focus return. |
| [preferences/ImageUploadField](../../src/components/preferences/ImageUploadField.tsx) | Updated | Return focus on closing the image cropper. |
| [preferences/PreferenceActions](../../src/components/preferences/PreferenceActions.tsx) | Reviewed | Preference actions already use a bounded scrolling container. |
| [preferences/PreferenceSectionDrawer](../../src/components/preferences/PreferenceSectionDrawer.tsx) | Reviewed | The preferences drawer has its own scrolling body. |
| [preview/FilePreviewLightbox](../../src/components/preview/FilePreviewLightbox.tsx) | Reviewed | The lightbox uses viewport insets and an independent toolbar. |
| [process/ProcessCancelDialog](../../src/components/process/ProcessCancelDialog.tsx) | Updated | Add a phone margin, wrap long actions and preserve initial focus on Stay on Page. |
| [process/SavedBulkLoadProfiles](../../src/components/process/SavedBulkLoadProfiles.tsx) | Updated | Constrain the profile confirmation, handle long labels and keep the existing safe focus for deletion. |
| [query/ColumnConfig](../../src/components/query/ColumnConfig.tsx) | Reviewed | Column settings use their parent’s measured available height and a separate scrolling list. |
| [query/ColumnStatsDialog](../../src/components/query/ColumnStatsDialog.tsx) | Updated | Add phone margins, compact padding and title wrapping to column statistics. |
| [query/FilterBuilder](../../src/components/query/FilterBuilder.tsx) | Updated | Bound custom date conditions to the available popover area. Let controls wrap. |
| [query/FilterValuePaster](../../src/components/query/FilterValuePaster.tsx) | Reviewed | The filter value editor is bounded and restores focus through its Radix trigger. |
| [query/RecordQuery](../../src/components/query/RecordQuery.tsx) | Updated | Bound the clear-filters prompt, wrap actions and return focus to Clear all on cancellation. |
| [query/RecordQuery](../../src/components/query/RecordQuery.tsx) | Reviewed | Mobile filter sheet has a viewport height cap and returns focus to its trigger. |
| [query/SavedViewsMenu](../../src/components/query/SavedViewsMenu.tsx) | Updated | Constrain saved view dialogs and return focus to the menu trigger or direct Save button. |
| [query/SelectionMenu](../../src/components/query/SelectionMenu.tsx) | Updated | Keep the subset selection form inside the phone viewport. |
| [query/VariantPicker](../../src/components/query/VariantPicker.tsx) | Updated | Bound the variant picker, make the list scroll and keep the keyboard selection visible. |
| [records/AssociatedRecords](../../src/components/records/AssociatedRecords.tsx) | Shared form | Use the shared record form. Fixed association keys remain excluded from editable fields. |
| [records/AuditHistoryDialog](../../src/components/records/AuditHistoryDialog.tsx) | Reviewed | History already bounds its scroll region and has narrow-screen tests for long labels. |
| [records/CreateChildFromLinkDialog](../../src/components/records/CreateChildFromLinkDialog.tsx) | Shared form | Use the shared record form for link-driven child creation, including the Parts Used example. |
| [records/DeleteConfirmDialog](../../src/components/records/DeleteConfirmDialog.tsx) | Updated | Align actions and allow the buttons to wrap. Keep deletion an explicit action. |
| [records/GotoRecordDialog](../../src/components/records/GotoRecordDialog.tsx) | Reviewed | Go to record already bounds its height and focuses its lookup input. |
| [records/RecordViewHeader](../../src/components/records/RecordViewHeader.tsx) | Reviewed | Record actions use a separate mobile bottom sheet with a scroll area. |
| [scripts/ScriptEditorDialog](../../src/components/scripts/ScriptEditorDialog.tsx) | Updated | Wrap script tools and long names. Keep actions aligned with the editor. |
| [search/SearchPage](../../src/components/search/SearchPage.tsx) | Updated | Return focus after dismissing the narrow-screen result preview. |
| [secured-data/RevealDialog](../../src/components/secured-data/RevealDialog.tsx) | Reviewed | The reveal prompt already constrains scrolling and wraps actions. |
| [sharing/ShareDialog](../../src/components/sharing/ShareDialog.tsx) | Updated | Bound the whole Share dialog, wrap audience rows and focus the first available input. |
| [sql-workbench/NotebookEditor](../../src/components/sql-workbench/NotebookEditor.tsx) | Updated | Restore focus after the notebook deletion confirmation. |
| [sql-workbench/WriteConfirmDialog](../../src/components/sql-workbench/WriteConfirmDialog.tsx) | Updated | Restore focus after the SQL write confirmation. Leave typed acknowledgement and row checks intact. |
| [widgets/ChildRecordListEditor](../../src/components/widgets/ChildRecordListEditor.tsx) | Updated | Focus the first editable field in a process child row, show fixed parent context and return to the opener. Saving still stages the row in the process. |
| [widgets/FilterAndColumnsSetupEditor](../../src/components/widgets/FilterAndColumnsSetupEditor.tsx) | Reviewed | Filter and column setup uses an inset full-screen editor. |
| [widgets/qfmd-bridge](../../src/components/widgets/qfmd-bridge.tsx) | Updated | Return focus after a bridge modal closes. |
| [widgets/RowBuilderEditor](../../src/components/widgets/RowBuilderEditor.tsx) | Updated | Use the shared wrapping action bar. Preserve the row editor’s own initial focus handling. |
| [widgets/blocks/QqqComposite](../../src/components/widgets/blocks/QqqComposite.tsx) | Updated | Return focus after closing a process-controlled composite. |
| [widgets/blocks/QqqComposite](../../src/components/widgets/blocks/QqqComposite.tsx) | Updated | Return focus after closing a host-controlled composite. |
| [widgets/pivot-table/PivotTableEditorDialog](../../src/components/widgets/pivot-table/PivotTableEditorDialog.tsx) | Reviewed | Pivot setup uses an inset full-screen editor. |
