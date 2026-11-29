from django.db import IntegrityError, transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from rest_framework import permissions, serializers, viewsets

from organizations.models import Company, Installation
from .models import (
    AbsenceType,
    Employee,
    EmployeeAbsence,
    EmploymentContract,
    JobRole,
    ScheduleEntry,
    ShiftTemplate,
    StaffingRequirement,
    WorkArea,
)
from .serializers import (
    AbsenceTypeSerializer,
    EmployeeAbsenceSerializer,
    EmployeeSerializer,
    EmploymentContractSerializer,
    JobRoleSerializer,
    ScheduleEntrySerializer,
    ShiftTemplateSerializer,
    StaffingRequirementSerializer,
    WorkAreaSerializer,
)


class InstallationScopedViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def get_company(self):
        return get_object_or_404(
            Company,
            id=self.kwargs["company_id"],
            memberships__user=self.request.user,
        )

    def get_installation(self):
        return get_object_or_404(
            Installation,
            id=self.kwargs["installation_id"],
            company=self.get_company(),
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["company"] = self.get_company()
        context["installation"] = self.get_installation()
        return context

    def perform_create(self, serializer):
        serializer.save(installation=self.get_installation())


class JobRoleViewSet(InstallationScopedViewSet):
    serializer_class = JobRoleSerializer

    def get_queryset(self):
        return JobRole.objects.filter(installation=self.get_installation())


class WorkAreaViewSet(InstallationScopedViewSet):
    serializer_class = WorkAreaSerializer

    def get_queryset(self):
        return WorkArea.objects.filter(installation=self.get_installation())


class ShiftTemplateViewSet(InstallationScopedViewSet):
    serializer_class = ShiftTemplateSerializer

    def get_queryset(self):
        return ShiftTemplate.objects.filter(installation=self.get_installation())


class EmployeeViewSet(InstallationScopedViewSet):
    serializer_class = EmployeeSerializer

    def get_queryset(self):
        return (
            Employee.objects.filter(installation=self.get_installation())
            .select_related("installation", "user")
            .prefetch_related("employee_job_roles__job_role", "contracts")
        )


class EmploymentContractViewSet(InstallationScopedViewSet):
    serializer_class = EmploymentContractSerializer

    def get_queryset(self):
        return EmploymentContract.objects.filter(
            employee__installation=self.get_installation()
        ).select_related("employee")

    def perform_create(self, serializer):
        serializer.save()


class EmployeeLockedWritesMixin:
    """Serialize schedule and absence writes for each affected employee."""
    def _lock_employees(self, request, instance=None):
        ids = [request.data.get("employee")]
        if instance:
            ids.append(instance.employee_id)
        ids = [value for value in ids if value]
        try:
            list(Employee.objects.filter(installation=self.get_installation(), pk__in=ids).order_by("pk").select_for_update())
        except (ValueError, DjangoValidationError):
            pass  # The serializer reports invalid employee IDs.

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        self._lock_employees(request)
        return super().create(request, *args, **kwargs)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        instance = get_object_or_404(self.get_queryset().select_for_update(of=("self",)), pk=kwargs["pk"])
        self.check_object_permissions(request, instance)
        self._lock_employees(request, instance)
        return super().update(request, *args, **kwargs)


class AbsenceTypeViewSet(InstallationScopedViewSet):
    serializer_class = AbsenceTypeSerializer
    http_method_names = ["get", "head", "options"]

    def get_queryset(self):
        self.get_installation()
        return AbsenceType.objects.all()


class EmployeeAbsenceViewSet(EmployeeLockedWritesMixin, InstallationScopedViewSet):
    serializer_class = EmployeeAbsenceSerializer

    def get_queryset(self):
        queryset = EmployeeAbsence.objects.filter(employee__installation=self.get_installation()).select_related("employee", "absence_type")
        start = self.request.query_params.get("start")
        end = self.request.query_params.get("end")
        if start:
            queryset = queryset.filter(end_date__gte=serializers.DateField().run_validation(start))
        if end:
            queryset = queryset.filter(start_date__lte=serializers.DateField().run_validation(end))
        return queryset

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class ScheduleEntryViewSet(EmployeeLockedWritesMixin, InstallationScopedViewSet):
    serializer_class = ScheduleEntrySerializer

    def get_queryset(self):
        return ScheduleEntry.objects.filter(
            employee__installation=self.get_installation()
        ).select_related("employee", "job_role", "work_area", "shift_template", "created_by")

    def perform_create(self, serializer):
        try:
            serializer.save(created_by=self.request.user)
        except IntegrityError as exc:
            raise serializers.ValidationError(
                {"non_field_errors": "The employee already has an overlapping schedule entry."}
            ) from exc

    def perform_update(self, serializer):
        try:
            serializer.save()
        except IntegrityError as exc:
            raise serializers.ValidationError(
                {"non_field_errors": "The employee already has an overlapping schedule entry."}
            ) from exc


class StaffingRequirementViewSet(InstallationScopedViewSet):
    serializer_class = StaffingRequirementSerializer

    def get_queryset(self):
        return StaffingRequirement.objects.filter(
            shift_template__installation=self.get_installation()
        ).select_related("shift_template", "job_role", "work_area")

    def perform_create(self, serializer):
        serializer.save()
