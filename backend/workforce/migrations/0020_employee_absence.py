import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def seed_types(apps, schema_editor):
    model = apps.get_model("workforce", "AbsenceType")
    for code, name in (("day-off", "Day off"), ("vacation", "Vacation"), ("owed-day", "Owed day")):
        model.objects.get_or_create(code=code, defaults={"name": name})


class Migration(migrations.Migration):
    dependencies = [
        ("workforce", "0019_remove_installation_resource_code"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="AbsenceType",
            fields=[("code", models.SlugField(max_length=50, primary_key=True, serialize=False)), ("name", models.CharField(max_length=100))],
            options={"ordering": ["name"]},
        ),
        migrations.CreateModel(
            name="EmployeeAbsence",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("start_date", models.DateField()),
                ("end_date", models.DateField()),
                ("notes", models.TextField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("absence_type", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="absences", to="workforce.absencetype")),
                ("created_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
                ("employee", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="absences", to="workforce.employee")),
            ],
            options={"ordering": ["start_date", "employee__first_name"], "constraints": [models.CheckConstraint(condition=models.Q(("end_date__gte", models.F("start_date"))), name="absence_end_not_before_start")]},
        ),
        migrations.RunPython(seed_types, migrations.RunPython.noop),
    ]
