from django.urls import include, path

urlpatterns = [
    path("", include("warehouse.urls")),
]