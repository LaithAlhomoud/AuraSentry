# Generated manually for TwinFloorArea + Warehouse twin map fields

import django.db.models.deletion
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("warehouse", "0004_warehouse_user_profile"),
    ]

    operations = [
        migrations.AddField(
            model_name="warehouse",
            name="twin_map_extent",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="warehouse",
            name="twin_floor_image_url",
            field=models.TextField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="TwinFloorArea",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("name", models.CharField(max_length=120)),
                ("map_shape", models.JSONField(blank=True, default=dict)),
                ("twin_bounds", models.JSONField(blank=True, null=True)),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "warehouse",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="twin_floor_areas",
                        to="warehouse.warehouse",
                    ),
                ),
            ],
            options={
                "db_table": "twin_floor_areas",
            },
        ),
        migrations.AddConstraint(
            model_name="twinfloorarea",
            constraint=models.UniqueConstraint(
                fields=("warehouse", "name"),
                name="uniq_twin_floor_area_warehouse_name",
            ),
        ),
    ]
