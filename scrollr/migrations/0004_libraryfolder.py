from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("scrollr", "0003_post_file_size"),
    ]

    operations = [
        migrations.CreateModel(
            name="LibraryFolder",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("path", models.CharField(max_length=1024, unique=True)),
            ],
        ),
    ]
